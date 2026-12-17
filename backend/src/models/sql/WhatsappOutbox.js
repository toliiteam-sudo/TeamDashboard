const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'WhatsappOutbox',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      eventKey: {
        type: DataTypes.STRING(191),
        allowNull: false,
        unique: true,
        field: 'event_key',
      },
      dedupeHash: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'dedupe_hash',
      },
      eventType: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'event_type',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'project_id',
      },
      ticketId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'ticket_id',
      },
      ticketCode: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '',
        field: 'ticket_code',
      },
      targetJid: {
        type: DataTypes.STRING(128),
        allowNull: false,
        field: 'target_jid',
      },
      messageText: {
        type: DataTypes.TEXT,
        allowNull: false,
        field: 'message_text',
      },
      mentionsJson: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '[]',
        field: 'mentions_json',
      },
      status: {
        type: DataTypes.ENUM('pending', 'processing', 'sent', 'failed', 'skipped'),
        allowNull: false,
        defaultValue: 'pending',
      },
      attempts: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
      maxAttempts: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 5,
        field: 'max_attempts',
      },
      nextRetryAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'next_retry_at',
      },
      sentAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'sent_at',
      },
      waMessageId: {
        type: DataTypes.STRING(128),
        allowNull: false,
        defaultValue: '',
        field: 'wa_message_id',
      },
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true,
        field: 'last_error',
      },
    },
    {
      tableName: 'whatsapp_outbox',
      timestamps: true,
      underscored: true,
    }
  );
