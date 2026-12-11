module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'whatsapp_auth_creds',
      {
        session_id: {
          type: Sequelize.STRING(64),
          allowNull: false,
          primaryKey: true,
        },
        data: {
          type: Sequelize.TEXT('long'),
          allowNull: false,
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

    await queryInterface.createTable(
      'whatsapp_auth_keys',
      {
        session_id: {
          type: Sequelize.STRING(64),
          allowNull: false,
          primaryKey: true,
        },
        key_type: {
          type: Sequelize.STRING(64),
          allowNull: false,
          primaryKey: true,
        },
        key_id: {
          type: Sequelize.STRING(191),
          allowNull: false,
          primaryKey: true,
        },
        data: {
          type: Sequelize.TEXT('long'),
          allowNull: false,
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
    await queryInterface.dropTable('whatsapp_auth_keys');
    await queryInterface.dropTable('whatsapp_auth_creds');
  },
};
