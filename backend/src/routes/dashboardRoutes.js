const express = require('express');
const { getDashboardData } = require('../controllers/dashboardController');
const { protect } = require('../middleware/auth');
const { requireProjectAccess } = require('../middleware/projectContext');

const router = express.Router();

router.get('/', protect, requireProjectAccess({ source: 'context' }), getDashboardData);

module.exports = router;
