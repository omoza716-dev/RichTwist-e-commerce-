const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { db } = require('../database');
const { requireCustomer } = require('../middleware/auth');

// GET session status
router.get('/session', (req, res) => {
  if (req.session.admin) {
    return res.json({ loggedIn: true, role: 'admin', user: req.session.admin });
  } else if (req.session.customer) {
    return res.json({ loggedIn: true, role: 'customer', user: req.session.customer });
  }
  return res.json({ loggedIn: false });
});

// GET /api/auth/check-phone
router.get('/check-phone', (req, res) => {
  const { phone } = req.query;
  if (!phone) {
    return res.status(400).json({ error: 'Phone number is required' });
  }
  try {
    const customer = db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone);
    res.json({ exists: !!customer });
  } catch (error) {
    console.error('Check phone error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST login
router.post('/login', async (req, res) => {
  const { phone, password } = req.body;

  if (!phone || !password) {
    return res.status(400).json({ error: 'Mobile number and password are required' });
  }

  try {
    const customer = db.prepare('SELECT * FROM customers WHERE phone = ?').get(phone);
    if (!customer) {
      return res.status(401).json({ error: 'Invalid mobile number or password' });
    }

    const match = await bcrypt.compare(password, customer.password_hash);
    if (!match) {
      return res.status(401).json({ error: 'Invalid mobile number or password' });
    }

    req.session.customer = {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email
    };

    res.json({ message: 'Login successful', user: req.session.customer });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST register
router.post('/register', async (req, res) => {
  const { name, phone, email, password } = req.body;

  if (!name || !phone || !password) {
    return res.status(400).json({ error: 'Name, phone number, and password are required' });
  }

  if (phone.length !== 10 || !/^\d+$/.test(phone)) {
    return res.status(400).json({ error: 'Phone number must be exactly 10 digits' });
  }

  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long' });
  }

  try {
    const existing = db.prepare('SELECT id FROM customers WHERE phone = ?').get(phone);
    if (existing) {
      return res.status(409).json({ error: 'Mobile number is already registered' });
    }

    const hash = await bcrypt.hash(password, 12);
    const info = db.prepare(`
      INSERT INTO customers (name, phone, email, password_hash)
      VALUES (?, ?, ?, ?)
    `).run(name, phone, email || null, hash);

    const customerId = Number(info.lastInsertRowid);

    req.session.customer = {
      id: customerId,
      name,
      phone,
      email: email || null
    };

    res.status(201).json({ message: 'Registration successful', user: req.session.customer });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST change password
router.post('/change-password', requireCustomer, async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  const customerId = req.session.customer.id;

  if (!oldPassword || !newPassword) {
    return res.status(400).json({ error: 'Old password and new password are required' });
  }

  if (newPassword.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long' });
  }

  try {
    const customer = db.prepare('SELECT password_hash FROM customers WHERE id = ?').get(customerId);
    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const match = await bcrypt.compare(oldPassword, customer.password_hash);
    if (!match) {
      return res.status(400).json({ error: 'Incorrect current password' });
    }

    const hash = await bcrypt.hash(newPassword, 12);
    db.prepare('UPDATE customers SET password_hash = ? WHERE id = ?').run(hash, customerId);

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST logout
router.post('/logout', (req, res) => {
  req.session.destroy(err => {
    if (err) {
      return res.status(500).json({ error: 'Could not log out' });
    }
    res.clearCookie('connect.sid');
    res.json({ message: 'Logout successful' });
  });
});

module.exports = router;