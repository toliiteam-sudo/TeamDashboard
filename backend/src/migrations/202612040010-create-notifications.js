module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'notifications',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        user_id: {
          type: Sequelize.INTEGER.UNSIGNED,
          allowNull: false,
          references: { model: 'users', key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        category: {
          type: Sequelize.ENUM(
            'Assignment',
            'Comment',
            'Status change',
            'Deadline approaching',
            'Overdue',
            'APK release',
            'QA verification failed'
          ),
          allowNull: false,
          defaultValue: 'Assignment',
        },
        title: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        message: {
          type: Sequelize.TEXT,
          allowNull: false,
        },
        sub_label: {
          type: Sequelize.STRING(160),
          allowNull: false,
          defaultValue: '',
        },
        ticket_code: {
          type: Sequelize.STRING(32),
          allowNull: false,
          defaultValue: '',
        },
        action_url: {
          type: Sequelize.STRING(255),
          allowNull: false,
          defaultValue: '',
        },
        display_time: {
          type: Sequelize.STRING(64),
          allowNull: false,
          defaultValue: '',
        },
        read: {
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

    await queryInterface.addIndex('notifications', ['user_id', 'read', 'created_at'], {
      name: 'idx_notifications_user_read_created',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('notifications');
  },
};
