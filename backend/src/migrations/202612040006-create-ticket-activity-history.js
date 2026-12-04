module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'ticket_activity_history',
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
        text: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        display_time: {
          type: Sequelize.STRING(64),
          allowNull: false,
        },
        sort_order: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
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

    await queryInterface.addIndex('ticket_activity_history', ['ticket_id', 'sort_order'], {
      name: 'idx_ticket_history_ticket_order',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ticket_activity_history');
  },
};
