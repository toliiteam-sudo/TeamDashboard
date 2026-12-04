module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'ticket_attachments',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        ticket_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'tickets', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        comment_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'ticket_comments', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        filename: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        original_name: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        file_type: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: 'PNG',
        },
        size_bytes: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        duration_label: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        preview_label: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: '',
        },
        url: {
          type: Sequelize.STRING(512),
          allowNull: false,
        },
        created_at: {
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

    await queryInterface.addIndex('ticket_attachments', ['ticket_id'], {
      name: 'idx_ticket_attachments_ticket',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ticket_attachments');
  },
};
