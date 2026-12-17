const path = require('path');
const jwt = require('jsonwebtoken');
const { User, Ticket, TicketAttachment } = require('../models/sql');
const { getJwtSecret } = require('../middleware/auth');
const { authorizeProjectForRecord } = require('../middleware/projectContext');
const { serializeUser } = require('../utils/sqlSerializers');
const { openAttachmentStream } = require('../services/objectStorage');

const TICKET_CODE_REGEX = /^[A-Z0-9]{2,16}-\d+$/i;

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
    const rawFilename = String(req.params.filename || '').trim();
    const safeFilename = path.basename(rawFilename);
    if (!safeFilename || safeFilename !== rawFilename || safeFilename === '.' || safeFilename === '..') {
      return res.status(404).json({ message: 'Attachment file not found on server.' });
    }

    const attachment = await TicketAttachment.findOne({
      where: { filename: safeFilename },
    });
    if (!attachment) {
      return res.status(404).json({ message: 'Attachment file not found on server.' });
    }

    const ticket = await Ticket.findByPk(attachment.ticketId, {
      attributes: ['id', 'projectId'],
    });
    if (!ticket) {
      return res.status(404).json({ message: 'Attachment file not found on server.' });
    }

    await authorizeProjectForRecord(req, ticket.projectId);

    const asset = await openAttachmentStream(attachment.filename);
    if (!asset) {
      return res.status(404).json({ message: 'Attachment file not found on server.' });
    }
    const forceDownload = req.query.download === '1' || req.query.download === 'true';
    return sendStoredStream(res, asset, attachment.originalName || asset.safeName, forceDownload);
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

    const ticket = TICKET_CODE_REGEX.test(rawTicket)
      ? await Ticket.findOne({ where: { ticketId: rawTicket.toUpperCase() } })
      : await Ticket.findByPk(Number(rawTicket) || 0);

    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }

    await authorizeProjectForRecord(req, ticket.projectId);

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
