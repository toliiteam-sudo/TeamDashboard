const express = require('express');
const { login, getMe, getGoogleConfig, googleLogin } = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.post('/login', login);
router.get('/google-config', getGoogleConfig);
router.post('/google', googleLogin);
router.get('/me', protect, getMe);

module.exports = router;
