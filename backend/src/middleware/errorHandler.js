const multer = require('multer');

const errorHandler = (err, _req, res, _next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Attachment exceeds the 15 MB size limit.' });
    }
    return res.status(400).json({ message: 'Invalid file upload request.' });
  }

  if (err.name === 'SequelizeValidationError') {
    const messages = (err.errors || []).map((e) => e.message);
    return res.status(400).json({ message: messages.join(', ') || 'Validation failed.' });
  }

  if (err.name === 'SequelizeUniqueConstraintError') {
    return res.status(409).json({ message: 'Duplicate record already exists.' });
  }

  if (err.name === 'SequelizeForeignKeyConstraintError') {
    return res.status(400).json({ message: 'Invalid related reference.' });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500 || process.env.NODE_ENV !== 'production') {
    console.error(`[${statusCode}] ${err.name || 'Error'}: ${err.message}`);
  }
  const safeMessage =
    statusCode >= 500 ? 'Internal server error.' : err.message || 'Request failed.';

  res.status(statusCode).json({ message: safeMessage });
};

module.exports = errorHandler;
