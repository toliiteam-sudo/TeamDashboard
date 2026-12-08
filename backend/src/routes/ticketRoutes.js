const express = require('express');
const {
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
const upload = require('../middleware/upload');

const router = express.Router();

router.use(protect);

router.get('/', getTickets);
router.get('/:id', getTicketById);
router.get('/:id/attachments/:attachmentId', serveTicketAttachment);
router.post('/', upload.array('attachments', 10), createTicket);
router.post('/:id/attachments', upload.array('attachments', 10), addAttachments);
router.post('/:id/comments', upload.array('attachments', 5), addComment);
router.post('/:id/links', addTicketLink);
router.delete('/:id/links/:linkId', removeTicketLink);
router.patch('/:id/status', updateTicketStatus);
router.patch('/:id', updateTicket);
router.delete('/:id', deleteTicket);

module.exports = router;
