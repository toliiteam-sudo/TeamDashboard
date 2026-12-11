const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'WhatsappAuthKey',
    {
      sessionId: {
        type: DataTypes.STRING(64),
        allowNull: false,
        primaryKey: true,
        field: 'session_id',
      },
      keyType: {
        type: DataTypes.STRING(64),
        allowNull: false,
        primaryKey: true,
        field: 'key_type',
      },
      keyId: {
        type: DataTypes.STRING(191),
        allowNull: false,
        primaryKey: true,
        field: 'key_id',
      },
      data: {
        type: DataTypes.TEXT('long'),
        allowNull: false,
      },
    },
    {
      tableName: 'whatsapp_auth_keys',
      timestamps: true,
      underscored: true,
    }
  );
