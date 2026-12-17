const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'WhatsappSettings',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      settingKey: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        defaultValue: 'default',
        field: 'setting_key',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'project_id',
      },
      isEnabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'is_enabled',
      },
      selectedGroupJid: {
        type: DataTypes.STRING(128),
        allowNull: false,
        defaultValue: '',
        field: 'selected_group_jid',
      },
      selectedGroupName: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: '',
        field: 'selected_group_name',
      },
      testVerifiedAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'test_verified_at',
      },
      notifyCreated: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_created',
      },
      notifyStatus: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_status',
      },
      notifyAssigned: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_assigned',
      },
      notifyUpdated: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_updated',
      },
      notifyComments: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_comments',
      },
      notifyAttachments: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_attachments',
      },
      notifyLinks: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_links',
      },
      notifyDeleted: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_deleted',
      },
      notifyReleases: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'notify_releases',
      },
      notifyReleaseArchived: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'notify_release_archived',
      },
      notifyTeamChanges: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'notify_team_changes',
      },
      connectionStatus: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'disconnected',
        field: 'connection_status',
      },
      connectedPhone: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '',
        field: 'connected_phone',
      },
      connectedName: {
        type: DataTypes.STRING(160),
        allowNull: false,
        defaultValue: '',
        field: 'connected_name',
      },
      lastConnectedAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'last_connected_at',
      },
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'last_error',
      },
    },
    {
      tableName: 'whatsapp_settings',
      timestamps: true,
      underscored: true,
    }
  );
