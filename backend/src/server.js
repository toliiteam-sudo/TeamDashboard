require('./config/loadEnv');
const { sequelize, User } = require('./models/sql');
const { getJwtSecret } = require('./middleware/auth');
const app = require('./app');
const whatsappService = require('./services/whatsappService');
const { startOutboxWorker, stopOutboxWorker } = require('./services/whatsappOutboxService');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    getJwtSecret();
    await sequelize.authenticate();
    const userColumns = await sequelize.getQueryInterface().describeTable('users');
    if (!userColumns.avatar_url) {
      User.removeAttribute('avatarUrl');
      console.warn(
        '[startup] users.avatar_url column not found; continuing without avatarUrl until migration 202612220001 runs.'
      );
    }
    const [rows] = await sequelize.query('SELECT VERSION() AS version');
    console.log(
      `MySQL 8 connected (${rows[0].version}) -> ${process.env.DB_NAME || 'tolii_workspace'}`
    );

    const server = app.listen(PORT, () => {
      console.log(`TOLII Backend API (MySQL/Sequelize) listening on port ${PORT}`);
      startOutboxWorker();
      whatsappService.initializeIfAuthenticated().catch((waErr) => {
        console.error('[whatsapp] Startup connection failed:', waErr.message);
      });
    });

    const shutdown = async () => {
      stopOutboxWorker();
      await whatsappService.shutdown().catch(() => {});
      server.close(() => process.exit(0));
    };

    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (err) {
    console.error('Failed to start MySQL backend server:', err.message);
    process.exit(1);
  }
};

startServer();
