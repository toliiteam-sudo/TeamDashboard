const path = require('path');
const jwt = require('jsonwebtoken');
const { User, Ticket, TicketAttachment } = require('../models/sql');
const { getJwtSecret } = require('../middleware/auth');
const { serializeUser } = require('../utils/sqlSerializers');
const { openAttachmentStream } = require('../services/objectStorage');

const protectMedia = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
    const token = bearer || queryToken;

    if (!token) {
      return res.status(401).json({ message: 'Authentication required to access attachments.' });
    }

    const decoded = jwt.verify(token, getJwtSecret());
    const userId = Number(decoded.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(401).json({ message: 'Invalid or expired session.' });
    }

    const user = await User.findByPk(userId);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Invalid or expired session.' });
    }

    req.user = serializeUser(user);
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
};

function sendStoredStream(res, asset, downloadName, forceDownload) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  if (asset.contentType) {
    res.setHeader('Content-Type', asset.contentType);
  }
  if (Number.isFinite(Number(asset.contentLength))) {
    res.setHeader('Content-Length', String(asset.contentLength));
  }
  if (forceDownload) {
    const safeDownloadName = path.basename(String(downloadName || asset.safeName || 'attachment')).replace(/"/g, '');
    res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
  }

  asset.stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ message: 'Failed to stream attachment.' });
    } else {
      res.end();
    }
  });

  asset.stream.pipe(res);
}

const serveUploadFile = async (req, res, next) => {
  try {
    const asset = await openAttachmentStream(req.params.filename);
    if (!asset) {
      return res.status(404).json({ message: 'Attachment file not found on server.' });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    return sendStoredStream(res, asset, asset.safeName, forceDownload);
  } catch (err) {
    return next(err);
  }
};

const serveTicketAttachment = async (req, res, next) => {
  try {
    const rawTicket = String(req.params.id || '').trim();
    const attId = Number(req.params.attachmentId);
    if (!Number.isInteger(attId) || attId <= 0) {
      return res.status(404).json({ message: 'Attachment not found.' });
    }

    const ticket = rawTicket.toUpperCase().startsWith('TOLII-')
      ? await Ticket.findOne({ where: { ticketId: rawTicket.toUpperCase() } })
      : await Ticket.findByPk(Number(rawTicket) || 0);

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }

    const attachment = await TicketAttachment.findOne({
      where: { id: attId, ticketId: ticket.id },
    });
    if (!attachment) {
      return res.status(404).json({ message: 'Attachment not found for this ticket.' });
    }

    const asset = await openAttachmentStream(attachment.filename);
    if (!asset) {
      return res.status(404).json({ message: 'Attachment file is missing on server.' });
    }

    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    return sendStoredStream(res, asset, attachment.originalName || asset.safeName, forceDownload);
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  protectMedia,
  serveUploadFile,
  serveTicketAttachment,
};
