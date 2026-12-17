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
const { requireProjectAccess, requireProjectRole } = require('../middleware/projectContext');

const router = express.Router();

router.use(protect);

// Project-scoped WhatsApp configuration & outbox (Global Admin or that project's Project Admin)
router.get(
  '/status',
  requireProjectAccess({ source: 'context' }),
  requireProjectRole('Project Admin'),
  getWhatsappStatus
);
router.patch(
  '/config',
  requireProjectAccess({ source: 'context', requireActive: true }),
  requireProjectRole('Project Admin'),
  updateWhatsappConfig
);
router.post(
  '/test',
  requireProjectAccess({ source: 'context', requireActive: true }),
  requireProjectRole('Project Admin'),
  sendTestWhatsappMessage
);
router.post('/outbox/:id/retry', retryFailedOutboxItem);

// Shared Baileys session lifecycle & group discovery (Global Administrator only)
router.post('/connect', authorizeRoles('Administrator'), connectWhatsapp);
router.post('/disconnect', authorizeRoles('Administrator'), disconnectWhatsapp);
router.get('/groups', authorizeRoles('Administrator'), listWhatsappGroups);

module.exports = router;
