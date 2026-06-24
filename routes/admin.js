const express = require('express');
const router = express.Router();
const { db } = require('../database');
const { requireAdmin } = require('../middleware/auth');

// Hardcoded Admin Credentials (Pivoted to user requested values)
const ADMIN_EMAIL = 'admin123'; // lowercased internally for case-insensitivity
const ADMIN_PASSWORD = 'Admin@12345';

// POST /api/admin/login
router.post('/login', (req, res) => {
  const { email, password } = req.body;
  
  // Clean inputs to prevent trailing whitespaces/case issues from copy-paste
  const cleanEmail = email ? email.trim().toLowerCase() : '';
  const cleanPassword = password ? password.trim() : '';

  console.log(`[ADMIN LOGIN DEBUG] Received Username: "${cleanEmail}", Password: "${cleanPassword}"`);

  if (cleanEmail === ADMIN_EMAIL && cleanPassword === ADMIN_PASSWORD) {
    req.session.admin = { email: 'Admin123' };
    return res.json({ success: true, message: 'Logged in as Admin successfully' });
  }

  res.status(401).json({ error: 'Invalid admin credentials' });
});

// All routes below require admin authentication
router.use(requireAdmin);

// GET /api/admin/stats
router.get('/stats', (req, res) => {
  try {
    const totalOrders = Number(db.prepare('SELECT COUNT(*) as count FROM orders').get().count);
    const pendingOrders = Number(db.prepare("SELECT COUNT(*) as count FROM orders WHERE status != 'Delivered'").get().count);
    const deliveredOrders = Number(db.prepare("SELECT COUNT(*) as count FROM orders WHERE status = 'Delivered'").get().count);
    const totalRevenueRaw = db.prepare('SELECT SUM(total) as total FROM orders').get().total;
    const totalRevenue = totalRevenueRaw !== null ? Number(totalRevenueRaw) : 0;

    res.json({
      totalOrders,
      pendingOrders,
      deliveredOrders,
      totalRevenue
    });
  } catch (error) {
    console.error('Error fetching admin stats:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/orders (with status filter and search)
router.get('/orders', (req, res) => {
  const { status, search } = req.query;

  try {
    let sql = `
      SELECT o.id, o.total, o.status, o.created_at,
             c.name as customer_name, c.phone as customer_phone,
             (SELECT SUM(quantity) FROM order_items WHERE order_id = o.id) as items_count
      FROM orders o
      JOIN customers c ON o.customer_id = c.id
    `;
    const conditions = [];
    const params = [];

    if (status && status !== 'All') {
      if (status === 'Pending') {
        conditions.push("o.status != 'Delivered'");
      } else {
        conditions.push('o.status = ?');
        params.push(status);
      }
    }

    if (search) {
      conditions.push('(o.id LIKE ? OR c.name LIKE ? OR c.phone LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ' ORDER BY o.created_at DESC';

    const orders = db.prepare(sql).all(...params);
    
    const formattedOrders = orders.map(o => ({
      id: Number(o.id),
      total: Number(o.total),
      status: o.status,
      created_at: o.created_at,
      customer_name: o.customer_name,
      customer_phone: o.customer_phone,
      items_count: o.items_count !== null ? Number(o.items_count) : 0
    }));

    res.json(formattedOrders);
  } catch (error) {
    console.error('Error fetching admin orders:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/orders/:id/status
router.put('/orders/:id/status', (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ error: 'Status is required' });
  }

  const validStatuses = ['Order Placed', 'Confirmed', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered'];
  if (!validStatuses.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }

  try {
    const updateOrder = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
    if (updateOrder.changes === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    db.prepare(`
      INSERT INTO order_status_log (order_id, status, updated_by)
      VALUES (?, ?, ?)
    `).run(id, status, 'admin');

    res.json({ success: true, message: `Order status updated to "${status}"` });
  } catch (error) {
    console.error('Error updating order status:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/orders/:id/shipment
router.put('/orders/:id/shipment', (req, res) => {
  const { id } = req.params;
  const { courier, tracking_number, estimated_delivery } = req.body;

  try {
    const info = db.prepare(`
      INSERT INTO shipments (order_id, courier, tracking_number, estimated_delivery, updated_at)
      VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(order_id) DO UPDATE SET
        courier = excluded.courier,
        tracking_number = excluded.tracking_number,
        estimated_delivery = excluded.estimated_delivery,
        updated_at = CURRENT_TIMESTAMP
    `).run(id, courier || null, tracking_number || null, estimated_delivery || null);

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Order shipment details could not be updated' });
    }

    res.json({ success: true, message: 'Shipment details updated successfully' });
  } catch (error) {
    console.error('Error updating shipment details:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/admin/products/:id
router.put('/products/:id', (req, res) => {
  const { id } = req.params;
  const { name, category, image_path, price, stock } = req.body;

  if (price === undefined || stock === undefined) {
    return res.status(400).json({ error: 'Price and Stock are required' });
  }

  try {
    let info;
    if (name && category && image_path) {
      info = db.prepare(`
        UPDATE products 
        SET name = ?, category = ?, image_path = ?, price = ?, stock = ? 
        WHERE id = ?
      `).run(name, category, image_path, Number(price), Number(stock), id);
    } else {
      info = db.prepare('UPDATE products SET price = ?, stock = ? WHERE id = ?').run(Number(price), Number(stock), id);
    }

    if (info.changes === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json({ success: true, message: 'Product updated successfully' });
  } catch (error) {
    console.error('Error updating product:', error);
    if (error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A product with this image path already exists' });
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/admin/products
router.get('/products', (req, res) => {
  try {
    const products = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
    res.json(products.map(p => ({
      id: Number(p.id),
      name: p.name,
      category: p.category,
      image_path: p.image_path,
      price: Number(p.price),
      stock: Number(p.stock),
      active: p.active === undefined ? 1 : Number(p.active)
    })));
  } catch (error) {
    console.error('Error fetching admin products:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/products
router.post('/products', (req, res) => {
  const { name, category, image_path, price, stock } = req.body;
  if (!name || !category || !image_path || price === undefined || stock === undefined) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  try {
    const info = db.prepare(`
      INSERT INTO products (name, category, image_path, price, stock, active)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(name, category, image_path, Number(price), Number(stock));
    
    res.status(201).json({ success: true, message: 'Product added successfully', id: Number(info.lastInsertRowid) });
  } catch (error) {
    console.error('Error adding product:', error);
    if (error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'A product with this image path already exists' });
    }
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/admin/products/:id
router.delete('/products/:id', (req, res) => {
  const { id } = req.params;
  try {
    const inOrder = db.prepare('SELECT id FROM order_items WHERE product_id = ?').get(id);
    if (inOrder) {
      db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(id);
      return res.json({ success: true, message: 'Product deactivated as it has associated past orders.' });
    } else {
      const info = db.prepare('DELETE FROM products WHERE id = ?').run(id);
      if (info.changes === 0) {
        return res.status(404).json({ error: 'Product not found' });
      }
      return res.json({ success: true, message: 'Product deleted successfully.' });
    }
  } catch (error) {
    console.error('Error deleting product:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;


