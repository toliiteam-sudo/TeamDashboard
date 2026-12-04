const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'WorkspaceSettings',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      settingKey: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true,
        defaultValue: 'default',
        field: 'setting_key',
      },
      workspaceName: {
        type: DataTypes.STRING(160),
        allowNull: false,
        defaultValue: 'TOLII Team Workspace',
        field: 'workspace_name',
      },
      defaultPriority: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'Medium',
        field: 'default_priority',
      },
      workspaceInformation: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: 'Internal Flutter development and QA',
        field: 'workspace_information',
      },
      prefAssignment: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'pref_assignment',
      },
      prefComment: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'pref_comment',
      },
      prefDeadline: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        field: 'pref_deadline',
      },
      prefRelease: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'pref_release',
      },
    },
    {
      tableName: 'workspace_settings',
      timestamps: true,
      underscored: true,
    }
  );
