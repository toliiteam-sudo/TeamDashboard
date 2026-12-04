module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'ticket_assignees',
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
        user_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        position: {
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

    await queryInterface.addConstraint('ticket_assignees', {
      fields: ['ticket_id', 'user_id'],
      type: 'unique',
      name: 'uq_ticket_assignees_ticket_user',
    });
    await queryInterface.addIndex('ticket_assignees', ['user_id'], {
      name: 'idx_ticket_assignees_user',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ticket_assignees');
  },
};
