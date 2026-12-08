const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'TicketLink',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      sourceTicketId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'source_ticket_id',
      },
      targetTicketId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'target_ticket_id',
      },
      linkType: {
        type: DataTypes.ENUM('relates_to', 'blocks', 'is_blocked_by', 'duplicates'),
        allowNull: false,
        defaultValue: 'relates_to',
        field: 'link_type',
      },
      createdById: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'created_by_id',
      },
    },
    {
      tableName: 'ticket_links',
      timestamps: true,
      underscored: true,
    }
  );
