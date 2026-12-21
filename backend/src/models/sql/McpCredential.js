const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'McpCredential',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(120),
        allowNull: false,
      },
      clientType: {
        type: DataTypes.STRING(48),
        allowNull: false,
        defaultValue: 'other',
        field: 'client_type',
      },
      tokenPrefix: {
        type: DataTypes.STRING(24),
        allowNull: false,
        field: 'token_prefix',
      },
      tokenHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        field: 'token_hash',
      },
      userId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'user_id',
      },
      scopesJson: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '["read","write"]',
        field: 'scopes_json',
      },
      allowedProjectIdsJson: {
        type: DataTypes.TEXT,
        allowNull: true,
        defaultValue: null,
        field: 'allowed_project_ids_json',
      },
      expiresAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'expires_at',
      },
      revokedAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'revoked_at',
      },
      lastUsedAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'last_used_at',
      },
      lastUsedIp: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'last_used_ip',
      },
      createdById: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'created_by_id',
      },
    },
    {
      tableName: 'mcp_credentials',
      timestamps: true,
      underscored: true,
    }
  );
