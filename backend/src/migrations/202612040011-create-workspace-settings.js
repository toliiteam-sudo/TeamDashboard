module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'workspace_settings',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        setting_key: {
          type: Sequelize.STRING(64),
          allowNull: false,
          unique: true,
          defaultValue: 'default',
        },
        workspace_name: {
          type: Sequelize.STRING(160),
          allowNull: false,
          defaultValue: 'TOLII Team Workspace',
        },
        default_priority: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: 'Medium',
        },
        workspace_information: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: 'Internal Flutter development and QA',
        },
        pref_assignment: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        pref_comment: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        pref_deadline: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        pref_release: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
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
  },

  async down(queryInterface) {
    await queryInterface.dropTable('workspace_settings');
  },
};
