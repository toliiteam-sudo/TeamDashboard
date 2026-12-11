const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'WhatsappAuthCred',
    {
      sessionId: {
        type: DataTypes.STRING(64),
        allowNull: false,
        primaryKey: true,
        field: 'session_id',
      },
      data: {
        type: DataTypes.TEXT('long'),
        allowNull: false,
      },
    },
    {
      tableName: 'whatsapp_auth_creds',
      timestamps: true,
      underscored: true,
    }
  );
