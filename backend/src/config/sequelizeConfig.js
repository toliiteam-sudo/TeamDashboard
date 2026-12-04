require('dotenv').config();
const { buildSslOptions } = require('./sequelize');

const sslOptions = buildSslOptions();

const shared = {
  username: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'tolii_workspace',
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  dialect: 'mysql',
  dialectOptions: {
    charset: 'utf8mb4',
    ...(sslOptions ? { ssl: sslOptions } : {}),
  },
  define: {
    charset: 'utf8mb4',
    collate: 'utf8mb4_unicode_ci',
    underscored: true,
  },
  logging: false,
};

module.exports = {
  development: shared,
  test: shared,
  production: shared,
};
