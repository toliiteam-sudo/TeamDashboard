const PROJECT_MODULES_DEFAULT = JSON.stringify([
  'Authentication',
  'Booking',
  'Payments',
  'Activities',
  'Community',
  'Cafe',
  'Profile',
  'Notifications',
]);

async function hasTable(queryInterface, tableName) {
  const tables = await queryInterface.showAllTables();
  const normalized = tables.map((t) =>
    typeof t === 'string' ? t.toLowerCase() : String(Object.values(t)[0] || '').toLowerCase()
  );
  return normalized.includes(tableName.toLowerCase());
}

async function addNullableProjectIdIfMissing(queryInterface, Sequelize, tableName) {
  const def = await queryInterface.describeTable(tableName);
  if (!def.project_id) {
    await queryInterface.addColumn(tableName, 'project_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: true,
      defaultValue: null,
    });
  }
}

async function removeProjectIdIfPresent(queryInterface, tableName) {
  const def = await queryInterface.describeTable(tableName);
  if (def.project_id) {
    await queryInterface.removeColumn(tableName, 'project_id');
  }
}

module.exports = {
  async up(queryInterface, Sequelize) {
    if (!(await hasTable(queryInterface, 'projects'))) {
      await queryInterface.createTable(
        'projects',
        {
          id: {
            type: Sequelize.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
          },
          project_key: {
            type: Sequelize.STRING(16),
            allowNull: false,
            unique: true,
          },
          name: {
            type: Sequelize.STRING(120),
            allowNull: false,
          },
          description: {
            type: Sequelize.TEXT,
            allowNull: true,
          },
          status: {
            type: Sequelize.ENUM('Active', 'Archived'),
            allowNull: false,
            defaultValue: 'Active',
          },
          default_priority: {
            type: Sequelize.ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'),
            allowNull: false,
            defaultValue: 'MEDIUM',
          },
          modules_json: {
            type: Sequelize.TEXT,
            allowNull: false,
          },
          created_by_id: {
            type: Sequelize.INTEGER.UNSIGNED,
            allowNull: true,
          },
          archived_at: {
            type: Sequelize.DATE(3),
            allowNull: true,
          },
          created_at: {
            type: Sequelize.DATE(3),
            allowNull: false,
            defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
          },
          updated_at: {
            type: Sequelize.DATE(3),
            allowNull: false,
            defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
          },
        },
        {
          charset: 'utf8mb4',
          collate: 'utf8mb4_unicode_ci',
        }
      );

      await queryInterface.addIndex('projects', ['status'], {
        name: 'idx_projects_status',
      });
    }

    if (!(await hasTable(queryInterface, 'project_members'))) {
      await queryInterface.createTable(
        'project_members',
        {
          id: {
            type: Sequelize.INTEGER.UNSIGNED,
            autoIncrement: true,
            primaryKey: true,
          },
          project_id: {
            type: Sequelize.INTEGER.UNSIGNED,
            allowNull: false,
          },
          user_id: {
            type: Sequelize.INTEGER.UNSIGNED,
            allowNull: false,
          },
          project_role: {
            type: Sequelize.ENUM('Project Admin', 'Developer', 'Tester', 'Viewer'),
            allowNull: false,
            defaultValue: 'Developer',
          },
          added_by_id: {
            type: Sequelize.INTEGER.UNSIGNED,
            allowNull: true,
          },
          created_at: {
            type: Sequelize.DATE(3),
            allowNull: false,
            defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
          },
          updated_at: {
            type: Sequelize.DATE(3),
            allowNull: false,
            defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
          },
        },
        {
          charset: 'utf8mb4',
          collate: 'utf8mb4_unicode_ci',
        }
      );

      await queryInterface.addConstraint('project_members', {
        fields: ['project_id', 'user_id'],
        type: 'unique',
        name: 'uq_project_members_project_user',
      });
      await queryInterface.addIndex('project_members', ['user_id'], {
        name: 'idx_project_members_user',
      });
    }

    const scopedTables = [
      'tickets',
      'releases',
      'activities',
      'notifications',
      'whatsapp_settings',
      'whatsapp_outbox',
    ];
    for (const table of scopedTables) {
      await addNullableProjectIdIfMissing(queryInterface, Sequelize, table);
    }
  },

  async down(queryInterface) {
    if (await hasTable(queryInterface, 'projects')) {
      const [projectRows] = await queryInterface.sequelize.query(
        'SELECT id, project_key FROM projects'
      );
      if (projectRows.length > 0) {
        throw new Error(
          'Refusing to drop projects schema while project rows still exist. Roll back 202612140002 first or follow the explicit recovery procedure.'
        );
      }
    }

    const scopedTables = [
      'whatsapp_outbox',
      'whatsapp_settings',
      'notifications',
      'activities',
      'releases',
      'tickets',
    ];
    for (const table of scopedTables) {
      await removeProjectIdIfPresent(queryInterface, table);
    }

    if (await hasTable(queryInterface, 'project_members')) {
      await queryInterface.dropTable('project_members');
    }
    if (await hasTable(queryInterface, 'projects')) {
      await queryInterface.dropTable('projects');
    }
  },
  PROJECT_MODULES_DEFAULT,
};
