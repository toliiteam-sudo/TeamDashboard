module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'releases',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        name: {
          type: Sequelize.STRING(160),
          allowNull: false,
        },
        version: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        build_number: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          unique: true,
        },
        platform: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: 'Android',
        },
        framework: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: 'Flutter',
        },
        release_date: {
          type: Sequelize.DATE(3),
          allowNull: false,
          defaultValue: Sequelize.literal('CURRENT_TIMESTAMP(3)'),
        },
        status: {
          type: Sequelize.ENUM('Current', 'Archived'),
          allowNull: false,
          defaultValue: 'Current',
        },
        is_current: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        apk_source: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: 'Google Drive · restricted team link',
        },
        apk_url: {
          type: Sequelize.STRING(512),
          allowNull: false,
          defaultValue: '#',
        },
        release_notes: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        checklist_note: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        created_by_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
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

    await queryInterface.addIndex('releases', ['is_current', 'build_number'], {
      name: 'idx_releases_current_build',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('releases');
  },
};
