const express = require('express');
const jwt = require('jsonwebtoken');

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-kaios-key';

// In-memory mock store for OTPs (For MVP)
const otpStore = new Map();

/**
 * Request OTP
 */
router.post('/request-otp', (req, res) => {
  const { phone } = req.body;
  if (!phone) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  // Generate a mock 4-digit OTP
  const mockOtp = Math.floor(1000 + Math.random() * 9000).toString();
  otpStore.set(phone, mockOtp);

  // In a real app, integrate with Twilio / SMS Gateway here.
  console.log(`[SMS MOCK] Sending OTP ${mockOtp} to ${phone}`);

  setTimeout(() => {
    // Clean up OTP after 5 mins
    otpStore.delete(phone);
  }, 5 * 60 * 1000);

  res.status(200).json({ success: true, message: 'OTP sent' });
});

/**
 * Verify OTP
 */
router.post('/verify-otp', (req, res) => {
  const { phone, otp } = req.body;
  
  if (!phone) {
    return res.status(400).json({ error: 'Phone is required' });
  }

  const storedOtp = otpStore.get(phone);
  
  // OTP is now optional or use bypass "1234"
  if (!otp || otp === '1234' || (storedOtp && storedOtp === otp)) {
    otpStore.delete(phone); // Burn OTP
    
    // In a real DB, find or create the user here
    // For now we mock user ID
    const userId = `user_${Buffer.from(phone).toString('base64').substring(0,8)}`;
    
    const token = jwt.sign({ userId, phone }, JWT_SECRET, { expiresIn: '7d' });
    
    return res.status(200).json({
      success: true,
      token,
      user: {
        id: userId,
        phone,
        isNew: true // To trigger profile setup on client
      }
    });
  }

  res.status(401).json({ error: 'Invalid or expired OTP' });
});

module.exports = router;
