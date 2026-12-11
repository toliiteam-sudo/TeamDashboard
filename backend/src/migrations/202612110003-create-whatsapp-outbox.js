module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'whatsapp_outbox',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        event_key: {
          type: Sequelize.STRING(191),
          allowNull: false,
          unique: true,
        },
        dedupe_hash: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: '',
        },
        event_type: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        ticket_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
        },
        ticket_code: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        target_jid: {
          type: Sequelize.STRING(128),
          allowNull: false,
        },
        message_text: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        status: {
          type: Sequelize.ENUM('pending', 'processing', 'sent', 'failed', 'skipped'),
          allowNull: false,
          defaultValue: 'pending',
        },
        attempts: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        max_attempts: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 5,
        },
        next_retry_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        sent_at: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        wa_message_id: {
          type: Sequelize.STRING(128),
          allowNull: false,
          defaultValue: '',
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

    await queryInterface.addIndex('whatsapp_outbox', ['status', 'next_retry_at'], {
      name: 'idx_wa_outbox_status_retry',
    });
    await queryInterface.addIndex('whatsapp_outbox', ['dedupe_hash', 'created_at'], {
      name: 'idx_wa_outbox_dedupe_created',
    });
    await queryInterface.addIndex('whatsapp_outbox', ['ticket_id'], {
      name: 'idx_wa_outbox_ticket',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('whatsapp_outbox');
  },
};
