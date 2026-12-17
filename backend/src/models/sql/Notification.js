const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Notification',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      userId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'user_id',
      },
      actorId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'actor_id',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'project_id',
      },
      category: {
        type: DataTypes.ENUM(
          'Assignment',
          'Comment',
          'Status change',
          'Deadline approaching',
          'Overdue',
          'APK release',
          'QA verification failed',
          'Ticket created',
          'Mention',
          'Due date',
          'Ticket deleted'
        ),
        allowNull: false,
        defaultValue: 'Assignment',
      },
      title: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      message: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      subLabel: {
        type: DataTypes.STRING(160),
        allowNull: false,
        defaultValue: '',
        field: 'sub_label',
      },
      ticketCode: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: '',
        field: 'ticket_code',
      },
      actionUrl: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: '',
        field: 'action_url',
      },
      displayTime: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'display_time',
      },
      read: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    },
    {
      tableName: 'notifications',
      timestamps: true,
      underscored: true,
    }
  );
