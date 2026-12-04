module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'tickets',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        ticket_id: {
          type: Sequelize.STRING(32),
          allowNull: false,
          unique: true,
        },
        sequence_number: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          unique: true,
        },
        title: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        description: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        type: {
          type: Sequelize.ENUM('Bug', 'Feature', 'Suggestion', 'Task', 'QA'),
          allowNull: false,
          defaultValue: 'Bug',
        },
        priority: {
          type: Sequelize.ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'),
          allowNull: false,
          defaultValue: 'HIGH',
        },
        status: {
          type: Sequelize.ENUM('TODO', 'IN PROGRESS', 'DONE', 'VERIFIED', 'DRAFT'),
          allowNull: false,
          defaultValue: 'TODO',
        },
        module: {
          type: Sequelize.STRING(100),
          allowNull: false,
          defaultValue: 'Booking',
        },
        workflow_tag: {
          type: Sequelize.STRING(100),
          allowNull: false,
          defaultValue: '',
        },
        reporter_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'RESTRICT',
        },
        deadline: {
          type: Sequelize.DATE(3),
          allowNull: true,
        },
        expected_behaviour: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        actual_behaviour: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        steps_to_reproduce: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        device: {
          type: Sequelize.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        operating_system: {
          type: Sequelize.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        app_version: {
          type: Sequelize.STRING(120),
          allowNull: false,
          defaultValue: '',
        },
        reply_count: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0,
        },
        is_draft: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: false,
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

    await queryInterface.addIndex('tickets', ['status', 'updated_at'], {
      name: 'idx_tickets_status_updated',
    });
    await queryInterface.addIndex('tickets', ['priority'], {
      name: 'idx_tickets_priority',
    });
    await queryInterface.addIndex('tickets', ['module'], {
      name: 'idx_tickets_module',
    });
    await queryInterface.addIndex('tickets', ['reporter_id'], {
      name: 'idx_tickets_reporter',
    });
    await queryInterface.addIndex('tickets', ['deadline'], {
      name: 'idx_tickets_deadline',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('tickets');
  },
};
