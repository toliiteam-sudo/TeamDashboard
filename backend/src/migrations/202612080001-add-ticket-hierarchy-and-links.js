module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('tickets', 'type', {
      type: Sequelize.ENUM(
        'Bug',
        'Feature',
        'Suggestion',
        'Task',
        'QA',
        'Epic',
        'Story',
        'Subtask'
      ),
      allowNull: false,
      defaultValue: 'Bug',
    });

    await queryInterface.addColumn('tickets', 'parent_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: 'tickets', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    await queryInterface.addIndex('tickets', ['parent_id'], {
      name: 'idx_tickets_parent',
    });

    await queryInterface.createTable(
      'ticket_links',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        source_ticket_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'tickets', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        target_ticket_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'tickets', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        link_type: {
          type: Sequelize.ENUM('relates_to', 'blocks', 'is_blocked_by', 'duplicates'),
          allowNull: false,
          defaultValue: 'relates_to',
        },
        created_by_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: true,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'SET NULL',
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

    await queryInterface.addIndex(
      'ticket_links',
      ['source_ticket_id', 'target_ticket_id', 'link_type'],
      {
        unique: true,
        name: 'uniq_ticket_links_pair_type',
      }
    );
    await queryInterface.addIndex('ticket_links', ['target_ticket_id'], {
      name: 'idx_ticket_links_target',
    });
  },

  async down(queryInterface, Sequelize) {
    const [rows] = await queryInterface.sequelize.query(
      "SELECT COUNT(*) AS cnt FROM tickets WHERE type IN ('Epic', 'Story', 'Subtask')"
    );
    const count = Number(rows?.[0]?.cnt || 0);
    if (count > 0) {
      throw new Error(
        `Cannot rollback 202612080001-add-ticket-hierarchy-and-links: ${count} ticket(s) currently use Epic, Story, or Subtask. Handle or reassign those ticket types before rolling back.`
      );
    }

    await queryInterface.dropTable('ticket_links');
    await queryInterface.removeIndex('tickets', 'idx_tickets_parent');
    await queryInterface.removeColumn('tickets', 'parent_id');
    await queryInterface.changeColumn('tickets', 'type', {
      type: Sequelize.ENUM('Bug', 'Feature', 'Suggestion', 'Task', 'QA'),
      allowNull: false,
      defaultValue: 'Bug',
    });
  },
};
