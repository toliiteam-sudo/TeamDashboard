const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketAssignee',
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
      userId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'user_id',
      },
      position: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
    },
    {
      tableName: 'ticket_assignees',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
