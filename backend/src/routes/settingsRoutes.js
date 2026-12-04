const express = require('express');
const { getSettings, updateSettings } = require('../controllers/settingsController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.get('/', getSettings);
router.patch('/', updateSettings);

module.exports = router;
