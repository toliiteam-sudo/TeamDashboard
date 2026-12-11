const express = require('express');
const {
  getWhatsappStatus,
  connectWhatsapp,
  disconnectWhatsapp,
  listWhatsappGroups,
  updateWhatsappConfig,
  sendTestWhatsappMessage,
  retryFailedOutboxItem,
} = require('../controllers/whatsappController');
const { protect, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(protect, authorizeRoles('Administrator'));

router.get('/status', getWhatsappStatus);
router.post('/connect', connectWhatsapp);
router.post('/disconnect', disconnectWhatsapp);
router.get('/groups', listWhatsappGroups);
router.patch('/config', updateWhatsappConfig);
router.post('/test', sendTestWhatsappMessage);
router.post('/outbox/:id/retry', retryFailedOutboxItem);

module.exports = router;
