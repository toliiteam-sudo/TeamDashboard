module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'ticket_counters',
      {
        counter_key: {
          type: Sequelize.STRING(64),
          primaryKey: true,
          allowNull: false,
        },
        last_sequence: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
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

    // Seed 'tickets' counter safely and idempotently from current max sequence
    await queryInterface.sequelize.query(`
      INSERT INTO ticket_counters (counter_key, last_sequence)
      SELECT 'tickets', COALESCE(MAX(sequence_number), 0)
      FROM tickets
      ON DUPLICATE KEY UPDATE
        last_sequence = GREATEST(last_sequence, VALUES(last_sequence))
    `);
  },

  async down(queryInterface) {
    await queryInterface.dropTable('ticket_counters');
  },
};
