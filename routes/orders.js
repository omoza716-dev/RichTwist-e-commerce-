const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const { db } = require('../database');
const { requireCustomer } = require('../middleware/auth');

// Rate limiting for initiating checkout (OTP generation) - max 5 per hour
const otpLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  message: { error: 'Too many OTP requests from this IP. Please try again in an hour.' },
  standardHeaders: true,
  legacyHeaders: false
});

// POST /api/orders/initiate
router.post('/initiate', otpLimiter, async (req, res) => {
  const {
    name, phone, email,
    address1, address2, city, state, pin,
    password, confirmPassword,
    cartItems
  } = req.body;

  // Basic Validation
  if (!name || !phone || !address1 || !city || !state || !pin || !cartItems || !cartItems.length) {
    return res.status(400).json({ error: 'Missing required delivery or order details' });
  }

  if (phone.length !== 10 || !/^\d+$/.test(phone)) {
    return res.status(400).json({ error: 'Phone number must be exactly 10 digits' });
  }

  // Auth checking
  let customerId = null;
  const existingCustomer = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);

  if (req.session.customer) {
    customerId = req.session.customer.id;
  } else if (existingCustomer) {
    // Bypass password match checks so any registered mobile number can place orders freely
    customerId = existingCustomer.id;
  } else {
    // New customer registry: password check required
    if (!password || !confirmPassword) {
      return res.status(400).json({ error: 'Password is required to create your account' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }
  }

  // Calculate Order Total and check stock
  let total = 0;
  const verifiedItems = [];

  for (const item of cartItems) {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
    if (!product) {
      return res.status(400).json({ error: `Product with ID ${item.productId} not found` });
    }
    if (product.stock < item.quantity) {
      return res.status(400).json({ error: `Insufficient stock for product: ${product.name}. Available: ${product.stock}` });
    }
    total += product.price * item.quantity;
    verifiedItems.push({
      productId: product.id,
      quantity: item.quantity,
      unitPrice: product.price
    });
  }

  // Generate 6-digit OTP
  const otp = Math.floor(100000 + Math.random() * 900000).toString();

  // Save pending order details in session
  req.session.pendingOrder = {
    customer: {
      id: customerId,
      name,
      phone,
      email: email || null,
      password: password ? password : null
    },
    address: { address1, address2: address2 || null, city, state, pin },
    items: verifiedItems,
    total,
    otp,
    attempts: 0
  };

  console.log(`[OTP DEBUG] OTP for customer ${phone} is: ${otp}`);

  res.json({
    message: 'OTP initiated. Verify to complete your order.',
    otp: otp
  });
});

// POST /api/orders/verify-otp
router.post('/verify-otp', async (req, res) => {
  const { otp } = req.body;
  const pending = req.session.pendingOrder;

  if (!pending) {
    return res.status(400).json({ error: 'No pending order found. Please checkout again.' });
  }

  if (pending.attempts >= 3) {
    req.session.pendingOrder = null;
    return res.status(400).json({ error: 'Too many failed OTP attempts. Please try again.' });
  }

  if (pending.otp !== otp) {
    pending.attempts++;
    if (pending.attempts >= 3) {
      req.session.pendingOrder = null;
      return res.status(400).json({ error: 'Too many failed OTP attempts. Checkout session cleared.' });
    }
    return res.status(400).json({ error: `Incorrect OTP. Attempts remaining: ${3 - pending.attempts}` });
  }

  try {
    const executeOrderTransaction = db.transaction(async (pendingOrder) => {
      let customerId = pendingOrder.customer.id;

      // 1. Register new customer if not exists (with double-check to prevent UNIQUE constraint failure)
      if (!customerId) {
        const exists = db.prepare('SELECT id FROM customers WHERE phone = ?').get(pendingOrder.customer.phone);
        if (exists) {
          customerId = Number(exists.id);
        } else {
          const hash = await bcrypt.hash(pendingOrder.customer.password, 12);
          const info = db.prepare(`
            INSERT INTO customers (name, phone, email, password_hash)
            VALUES (?, ?, ?, ?)
          `).run(
            pendingOrder.customer.name,
            pendingOrder.customer.phone,
            pendingOrder.customer.email,
            hash
          );
          customerId = Number(info.lastInsertRowid);
        }
      }

      // 2. Insert Order
      const orderInfo = db.prepare(`
        INSERT INTO orders (customer_id, total, status, otp, otp_attempts)
        VALUES (?, ?, 'Order Placed', ?, ?)
      `).run(customerId, pendingOrder.total, pendingOrder.otp, pendingOrder.attempts);
      const orderId = Number(orderInfo.lastInsertRowid);

      // 3. Insert Address
      db.prepare(`
        INSERT INTO order_addresses (order_id, address1, address2, city, state, pin)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        orderId,
        pendingOrder.address.address1,
        pendingOrder.address.address2,
        pendingOrder.address.city,
        pendingOrder.address.state,
        pendingOrder.address.pin
      );

      // 4. Insert Order Items and Update Stock
      const insertItem = db.prepare(`
        INSERT INTO order_items (order_id, product_id, quantity, unit_price)
        VALUES (?, ?, ?, ?)
      `);
      const updateStock = db.prepare(`
        UPDATE products SET stock = stock - ? WHERE id = ?
      `);

      for (const item of pendingOrder.items) {
        insertItem.run(orderId, item.productId, item.quantity, item.unitPrice);
        updateStock.run(item.quantity, item.productId);
      }

      // 5. Create empty Shipment Tracker
      db.prepare(`
        INSERT INTO shipments (order_id) VALUES (?)
      `).run(orderId);

      // 6. Log Status
      db.prepare(`
        INSERT INTO order_status_log (order_id, status, updated_by)
        VALUES (?, ?, ?)
      `).run(orderId, 'Order Placed', 'system');

      return { orderId, customerId };
    });

    const result = await executeOrderTransaction(pending);

    req.session.customer = {
      id: result.customerId,
      name: pending.customer.name,
      phone: pending.customer.phone,
      email: pending.customer.email
    };

    req.session.pendingOrder = null;

    res.json({
      success: true,
      message: 'Order placed successfully!',
      orderId: result.orderId
    });

  } catch (error) {
    console.error('Verify OTP and commit order error:', error);
    res.status(500).json({ error: 'Internal server error while placing order.' });
  }
});

// GET /api/orders/my-orders
router.get('/my-orders', requireCustomer, (req, res) => {
  const customerId = req.session.customer.id;

  try {
    const orders = db.prepare(`
      SELECT o.id, o.total, o.status, o.created_at,
             (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) as items_count
      FROM orders o
      WHERE o.customer_id = ?
      ORDER BY o.created_at DESC
    `).all(customerId);

    const formattedOrders = orders.map(o => ({
      id: Number(o.id),
      total: Number(o.total),
      status: o.status,
      created_at: o.created_at,
      items_count: Number(o.items_count)
    }));

    res.json(formattedOrders);
  } catch (error) {
    console.error('Error fetching past orders:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/orders/:id
router.get('/:id', (req, res) => {
  const { id } = req.params;

  try {
    const order = db.prepare(`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.email as customer_email
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
      WHERE o.id = ?
    `).get(id);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (!req.session.admin && (!req.session.customer || req.session.customer.id !== Number(order.customer_id))) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const items = db.prepare(`
      SELECT oi.*, p.name as product_name, p.image_path
      FROM order_items oi
      JOIN products p ON oi.product_id = p.id
      WHERE oi.order_id = ?
    `).all(id);

    const address = db.prepare('SELECT * FROM order_addresses WHERE order_id = ?').get(id);
    const shipment = db.prepare('SELECT * FROM shipments WHERE order_id = ?').get(id);
    const statusLogs = db.prepare('SELECT * FROM order_status_log WHERE order_id = ? ORDER BY updated_at ASC').all(id);

    res.json({
      order: {
        id: Number(order.id),
        customer_id: Number(order.customer_id),
        total: Number(order.total),
        status: order.status,
        created_at: order.created_at,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        customer_email: order.customer_email
      },
      items: items.map(i => ({
        id: Number(i.id),
        order_id: Number(i.order_id),
        product_id: Number(i.product_id),
        quantity: Number(i.quantity),
        unit_price: Number(i.unit_price),
        product_name: i.product_name,
        image_path: i.image_path
      })),
      address: address ? {
        id: Number(address.id),
        order_id: Number(address.order_id),
        address1: address.address1,
        address2: address.address2,
        city: address.city,
        state: address.state,
        pin: address.pin
      } : null,
      shipment: shipment ? {
        id: Number(shipment.id),
        order_id: Number(shipment.order_id),
        courier: shipment.courier,
        tracking_number: shipment.tracking_number,
        estimated_delivery: shipment.estimated_delivery,
        updated_at: shipment.updated_at
      } : null,
      statusLogs: statusLogs.map(l => ({
        id: Number(l.id),
        order_id: Number(l.order_id),
        status: l.status,
        updated_by: l.updated_by,
        updated_at: l.updated_at
      }))
    });

  } catch (error) {
    console.error('Error fetching order details:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;