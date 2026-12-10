require('./config/loadEnv');
const { sequelize } = require('./models/sql');
const { getJwtSecret } = require('./middleware/auth');
const app = require('./app');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    getJwtSecret();
    await sequelize.authenticate();
    const [rows] = await sequelize.query('SELECT VERSION() AS version');
    console.log(
      `MySQL 8 connected (${rows[0].version}) -> ${process.env.DB_NAME || 'tolii_workspace'}`
    );

    app.listen(PORT, () => {
      console.log(`TOLII Backend API (MySQL/Sequelize) listening on port ${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start MySQL backend server:', err.message);
    process.exit(1);
  }
};

startServer();
