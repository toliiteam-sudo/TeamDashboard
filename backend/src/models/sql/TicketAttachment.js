const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketAttachment',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      ticketId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'ticket_id',
      },
      commentId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'comment_id',
      },
      filename: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      originalName: {
        type: DataTypes.STRING(255),
        allowNull: false,
        field: 'original_name',
      },
      fileType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'PNG',
        field: 'file_type',
      },
      sizeBytes: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'size_bytes',
      },
      durationLabel: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '',
        field: 'duration_label',
      },
      previewLabel: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: '',
        field: 'preview_label',
      },
      url: {
        type: DataTypes.STRING(512),
        allowNull: false,
      },
    },
    {
      tableName: 'ticket_attachments',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
