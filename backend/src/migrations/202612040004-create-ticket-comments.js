module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'ticket_comments',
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
        author_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        text: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        display_time: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: '',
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

    await queryInterface.addIndex('ticket_comments', ['ticket_id', 'created_at'], {
      name: 'idx_ticket_comments_ticket_created',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ticket_comments');
  },
};
