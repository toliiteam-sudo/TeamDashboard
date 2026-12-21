const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'McpAuditLog',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      credentialId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'credential_id',
      },
      userId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'user_id',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'project_id',
      },
      toolName: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'tool_name',
      },
      actionType: {
        type: DataTypes.ENUM('read', 'write', 'delete', 'auth'),
        allowNull: false,
        defaultValue: 'read',
        field: 'action_type',
      },
      targetRef: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'target_ref',
      },
      status: {
        type: DataTypes.ENUM('success', 'denied', 'error'),
        allowNull: false,
        defaultValue: 'success',
      },
      errorMessage: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'error_message',
      },
      durationMs: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'duration_ms',
      },
    },
    {
      tableName: 'mcp_audit_logs',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
