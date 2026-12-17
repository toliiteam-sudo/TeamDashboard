const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Activity',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      actorId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'actor_id',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'project_id',
      },
      action: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      ticketRefId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'ticket_ref_id',
      },
      ticketCode: {
        type: DataTypes.STRING(32),
        allowNull: false,
        field: 'ticket_code',
      },
      description: {
        type: DataTypes.STRING(255),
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
      tableName: 'activities',
      timestamps: true,
      underscored: true,
    }
  );
