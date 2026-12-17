const express = require('express');
const {
  requireTicketWriteAccess,
  getTickets,
  getTicketById,
  createTicket,
  updateTicketStatus,
  updateTicket,
  addComment,
  addAttachments,
  deleteTicket,
  addTicketLink,
  removeTicketLink,
} = require('../controllers/ticketController');
const { serveTicketAttachment } = require('../controllers/attachmentController');
const { protect } = require('../middleware/auth');
const { requireProjectAccess } = require('../middleware/projectContext');
const upload = require('../middleware/upload');

const router = express.Router();

const requireWritePermission = (req, res, next) => {
  if (!req.projectCapabilities?.canWriteWork) {
    return res.status(403).json({ message: 'Read-only project members cannot modify tickets.' });
  }
  return next();
};

router.use(protect);

router.get('/', requireProjectAccess({ source: 'context' }), getTickets);
router.get('/:id', getTicketById);
router.get('/:id/attachments/:attachmentId', serveTicketAttachment);
router.post(
  '/',
  requireProjectAccess({ source: 'context', requireActive: true }),
  requireWritePermission,
  upload.array('attachments', 10),
  createTicket
);
router.post(
  '/:id/attachments',
  requireTicketWriteAccess,
  upload.array('attachments', 10),
  addAttachments
);
router.post(
  '/:id/comments',
  requireTicketWriteAccess,
  upload.array('attachments', 5),
  addComment
);
router.post('/:id/links', addTicketLink);
router.delete('/:id/links/:linkId', removeTicketLink);
router.patch('/:id/status', updateTicketStatus);
router.patch('/:id', updateTicket);
router.delete('/:id', deleteTicket);

module.exports = router;
