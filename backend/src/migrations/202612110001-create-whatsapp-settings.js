module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'whatsapp_settings',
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
        is_enabled: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        selected_group_jid: {
          type: Sequelize.STRING(128),
          allowNull: false,
          defaultValue: '',
        },
        selected_group_name: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: '',
        },
        test_verified_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        notify_created: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_status: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_assigned: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_updated: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_comments: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_attachments: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_links: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_deleted: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_releases: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
        },
        notify_release_archived: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        notify_team_changes: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
        connection_status: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: 'disconnected',
        },
        connected_phone: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        connected_name: {
          type: Sequelize.STRING(160),
          allowNull: false,
          defaultValue: '',
        },
        last_connected_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        last_error: {
          type: Sequelize.TEXT,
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
  },

  async down(queryInterface) {
    await queryInterface.dropTable('whatsapp_settings');
  },
};
