const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../db');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-kaios-key';

// Middleware to authenticate
const authenticate = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  if (!authHeader) return res.status(401).json({ error: 'Missing token' });
  
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ error: 'Invalid token' });
  }
};

/**
 * Get Profile
 */
router.get('/', authenticate, async (req, res) => {
  try {
    // We are mocking proper DB selects mapping for simple MVP JSON right now
    // Actually we should query postgres here
    const { rows } = await db.query('SELECT phone, display_name, status_text, avatar_url FROM users WHERE id = $1', [req.user.userId]);
    
    if (rows.length === 0) {
      // Return default if not created yet (for mock auth flows that didn't INSERT)
      return res.status(200).json({
         phone: req.user.phone,
         display_name: 'Unknown User',
         status_text: 'Available',
         avatar_url: null
      });
    }
    
    res.status(200).json(rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * Update Profile
 */
router.put('/', authenticate, async (req, res) => {
  const { display_name, status_text } = req.body;
  try {
    // Upsert logic for simple mock flow where verify-otp didn't strictly insert into users table yet
    await db.query(`
      INSERT INTO users (id, phone, phone_hash, display_name, status_text) 
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (id) 
      DO UPDATE SET display_name = EXCLUDED.display_name, status_text = EXCLUDED.status_text, updated_at = NOW()
    `, [
      req.user.userId,
      req.user.phone,
      'hash_' + req.user.phone, // dummy hash for now
      display_name || 'User',
      status_text || 'Available'
    ]);
    res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

/**
 * Block a user
 */
router.post('/block', authenticate, async (req, res) => {
  const { block_id } = req.body;
  try {
    await db.query(`
      INSERT INTO blocked_users (blocker_id, blocked_id) 
      VALUES ($1, $2) ON CONFLICT DO NOTHING
    `, [req.user.userId, block_id]);
    res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to block user' });
  }
});

/**
 * Report a user
 */
router.post('/report', authenticate, async (req, res) => {
  const { report_id, reason } = req.body;
  try {
    // For MVP, we'll just log reports. In a full system, insert into a reports table.
    console.log(`[REPORT] User ${req.user.userId} reported ${report_id}. Reason: ${reason}`);
    res.status(200).json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to report user' });
  }
});

module.exports = router;
