const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'McpIdempotencyKey',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      credentialId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'credential_id',
      },
      toolName: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'tool_name',
      },
      idempotencyKey: {
        type: DataTypes.STRING(128),
        allowNull: false,
        field: 'idempotency_key',
      },
      responseJson: {
        type: DataTypes.TEXT('long'),
        allowNull: false,
        field: 'response_json',
      },
    },
    {
      tableName: 'mcp_idempotency_keys',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
