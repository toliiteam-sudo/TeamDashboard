const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketComment',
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
      authorId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'author_id',
      },
      text: {
        type: DataTypes.TEXT,
        allowNull: false,
      },
      displayTime: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: '',
        field: 'display_time',
      },
    },
    {
      tableName: 'ticket_comments',
      timestamps: true,
      underscored: true,
    }
  );
