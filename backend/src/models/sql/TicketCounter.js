const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketCounter',
    {
      counterKey: {
        type: DataTypes.STRING(64),
        primaryKey: true,
        allowNull: false,
        field: 'counter_key',
      },
      lastSequence: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        defaultValue: 0,
        field: 'last_sequence',
      },
    },
    {
      tableName: 'ticket_counters',
      timestamps: true,
      underscored: true,
    }
  );
