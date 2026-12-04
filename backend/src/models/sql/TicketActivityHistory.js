const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketActivityHistory',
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
      text: {
        type: DataTypes.STRING(255),
        allowNull: false,
      },
      displayTime: {
        type: DataTypes.STRING(64),
        allowNull: false,
        field: 'display_time',
      },
      sortOrder: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'sort_order',
      },
    },
    {
      tableName: 'ticket_activity_history',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
