const { DataTypes } = require('sequelize');

module.exports = (sequelize) =>
  sequelize.define(
    'Release',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      name: {
        type: DataTypes.STRING(160),
        allowNull: false,
      },
      version: {
        type: DataTypes.STRING(64),
        allowNull: false,
      },
      buildNumber: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'build_number',
      },
      projectId: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'project_id',
      },
      platform: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: 'Android',
      },
      framework: {
        type: DataTypes.STRING(64),
        allowNull: false,
        defaultValue: 'Flutter',
      },
      releaseDate: {
        type: DataTypes.DATE,
        allowNull: false,
        field: 'release_date',
      },
      status: {
        type: DataTypes.ENUM('Current', 'Archived'),
        allowNull: false,
        defaultValue: 'Current',
      },
      isCurrent: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
        field: 'is_current',
      },
      apkSource: {
        type: DataTypes.STRING(255),
        allowNull: false,
        defaultValue: 'Google Drive · restricted team link',
        field: 'apk_source',
      },
      apkUrl: {
        type: DataTypes.STRING(512),
        allowNull: false,
        defaultValue: '#',
        field: 'apk_url',
      },
      releaseNotes: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        field: 'release_notes',
      },
      checklistNote: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: '',
        field: 'checklist_note',
      },
      createdById: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: false,
        field: 'created_by_id',
      },
    },
    {
      tableName: 'releases',
      timestamps: true,
      underscored: true,
    }
  );
