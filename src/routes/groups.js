const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('../db');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-kaios-key';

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
 * Create a new Group
 */
router.post('/', authenticate, async (req, res) => {
  const { name, members } = req.body; // members = array of phone numbers or IDs
  
  if (!name || !members || !Array.isArray(members)) {
    return res.status(400).json({ error: 'Group name and members are required' });
  }

  const groupId = `grp_${Date.now()}`;
  
  try {
    // Insert into conversations
    await db.query('INSERT INTO conversations (id, type, name) VALUES ($1, $2, $3)', [groupId, 'group', name]);
    
    // Add creator as participant
    await db.query('INSERT INTO participants (conversation_id, user_id, joined_at) VALUES ($1, $2, NOW())', [groupId, req.user.userId]);
    
    // In a full app, we would resolve phone numbers to user IDs and add members
    
    res.status(201).json({ success: true, groupId, name });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error creating group' });
  }
});

/**
 * Get Groups for User
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT c.id, c.name 
      FROM conversations c
      JOIN participants p ON c.id = p.conversation_id
      WHERE p.user_id = $1 AND c.type = 'group'
    `, [req.user.userId]);
    
    res.status(200).json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error fetching groups' });
  }
});

module.exports = router;
