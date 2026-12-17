const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'ProjectMember',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'project_id',
      },
      userId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'user_id',
      },
      projectRole: {
        type: DataTypes.ENUM('Project Admin', 'Developer', 'Tester', 'Viewer'),
        allowNull: false,
        defaultValue: 'Developer',
        field: 'project_role',
      },
      addedById: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'added_by_id',
      },
    },
    {
      tableName: 'project_members',
      timestamps: true,
      underscored: true,
    }
  );
