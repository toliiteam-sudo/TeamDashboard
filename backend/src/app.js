const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const { sequelize } = require('./models/sql');
const { protect } = require('./middleware/auth');
const { protectMedia, serveUploadFile } = require('./controllers/attachmentController');
const errorHandler = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const ticketRoutes = require('./routes/ticketRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const userRoutes = require('./routes/userRoutes');
const releaseRoutes = require('./routes/releaseRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const whatsappRoutes = require('./routes/whatsappRoutes');
const projectRoutes = require('./routes/projectRoutes');
const mcpRoutes = require('./routes/mcpRoutes');
const mcpCredentialRoutes = require('./routes/mcpCredentialRoutes');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const rawOrigins = [
  process.env.CLIENT_URL,
  process.env.RENDER_EXTERNAL_URL,
  process.env.NODE_ENV !== 'production' ? 'http://localhost:5173' : '',
]
  .filter(Boolean)
  .join(',');

const allowedOrigins = rawOrigins
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors((req, callback) => {
    const origin = req.header('Origin');
    if (!origin) {
      return callback(null, { origin: true, credentials: true });
    }
    const normalizedOrigin = origin.replace(/\/$/, '');
    const hostHeader = req.get('host');
    const sameOrigin = hostHeader
      ? normalizedOrigin === `${req.protocol}://${hostHeader}`
      : false;
    if (sameOrigin || allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, { origin: true, credentials: true });
    }
    const err = new Error('Not allowed by CORS');
    err.statusCode = 403;
    return callback(err);
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.get('/uploads/:filename', protectMedia, serveUploadFile);
app.use('/uploads', (_req, res) => {
  res.status(404).json({ message: 'Attachment file not found.' });
});

app.get('/api/health', async (_req, res) => {
  try {
    await sequelize.authenticate();
    res.json({ status: 'ok', service: 'tolii-workspace-api', database: 'mysql' });
  } catch {
    res.status(503).json({ status: 'error', service: 'tolii-workspace-api', database: 'unavailable' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/users', userRoutes);
app.use('/api/releases', releaseRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/mcp-credentials', mcpCredentialRoutes);
app.use('/mcp', mcpRoutes);

app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'API route not found.' });
});

const backendPublic = path.join(__dirname, '..', 'public');
const frontendDist = path.join(__dirname, '..', '..', 'frontend', 'dist');
const staticFrontendDir = fs.existsSync(path.join(backendPublic, 'index.html'))
  ? backendPublic
  : frontendDist;
const shouldServeFrontend =
  (process.env.SERVE_FRONTEND === 'true' ||
    (process.env.NODE_ENV === 'production' && process.env.SERVE_FRONTEND !== 'false')) &&
  fs.existsSync(path.join(staticFrontendDir, 'index.html'));

if (shouldServeFrontend) {
  app.use(express.static(staticFrontendDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(staticFrontendDir, 'index.html'));
  });
}

app.use(errorHandler);

module.exports = app;
