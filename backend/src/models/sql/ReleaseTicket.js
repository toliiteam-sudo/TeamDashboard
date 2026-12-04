const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'ReleaseTicket',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      releaseId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'release_id',
      },
      ticketId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'ticket_id',
      },
      position: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
      },
    },
    {
      tableName: 'release_tickets',
      timestamps: true,
      updatedAt: false,
      underscored: true,
    }
  );
