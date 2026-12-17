const { DataTypes } = require('sequelize');

const DEFAULT_PROJECT_MODULES = [
  'Authentication',
  'Booking',
  'Payments',
  'Activities',
  'Community',
  'Cafe',
  'Profile',
  'Notifications',
];

module.exports = (sequelize) =>
  sequelize.define(
    'Project',
    {
      id: {
        type: DataTypes.INTEGER.UNSIGNED,
        autoIncrement: true,
        primaryKey: true,
      },
      projectKey: {
        type: DataTypes.STRING(16),
        allowNull: false,
        unique: true,
        field: 'project_key',
        set(value) {
          this.setDataValue(
            'projectKey',
            typeof value === 'string' ? value.trim().toUpperCase() : value
          );
        },
        validate: {
          notEmpty: true,
          is: {
            args: /^[A-Z0-9]{2,16}$/,
            msg: 'projectKey must be 2 to 16 uppercase alphanumeric characters.',
          },
        },
      },
      name: {
        type: DataTypes.STRING(120),
        allowNull: false,
        validate: {
          notEmpty: true,
        },
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      status: {
        type: DataTypes.ENUM('Active', 'Archived'),
        allowNull: false,
        defaultValue: 'Active',
      },
      defaultPriority: {
        type: DataTypes.ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'),
        allowNull: false,
        defaultValue: 'MEDIUM',
        field: 'default_priority',
      },
      modulesJson: {
        type: DataTypes.TEXT,
        allowNull: false,
        defaultValue: JSON.stringify(DEFAULT_PROJECT_MODULES),
        field: 'modules_json',
      },
      modules: {
        type: DataTypes.VIRTUAL,
        get() {
          try {
            const parsed = JSON.parse(this.getDataValue('modulesJson') || '[]');
            return Array.isArray(parsed) && parsed.length > 0
              ? parsed
              : [...DEFAULT_PROJECT_MODULES];
          } catch {
            return [...DEFAULT_PROJECT_MODULES];
          }
        },
        set(list) {
          const clean = Array.isArray(list)
            ? [...new Set(list.map((m) => String(m || '').trim()).filter(Boolean))]
            : [...DEFAULT_PROJECT_MODULES];
          this.setDataValue(
            'modulesJson',
            JSON.stringify(clean.length > 0 ? clean : DEFAULT_PROJECT_MODULES)
          );
        },
      },
      createdById: {
        type: DataTypes.INTEGER.UNSIGNED,
        allowNull: true,
        field: 'created_by_id',
      },
      archivedAt: {
        type: DataTypes.DATE(3),
        allowNull: true,
        field: 'archived_at',
      },
    },
    {
      tableName: 'projects',
      timestamps: true,
      underscored: true,
    }
  );
