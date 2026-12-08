module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('notifications', 'category', {
      type: Sequelize.ENUM(
        'Assignment',
        'Comment',
        'Status change',
        'Deadline approaching',
        'Overdue',
        'APK release',
        'QA verification failed',
        'Ticket created',
        'Mention',
        'Due date',
        'Ticket deleted'
      ),
      allowNull: false,
      defaultValue: 'Assignment',
    });

    await queryInterface.addColumn('notifications', 'actor_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onUpdate: 'CASCADE',
      onDelete: 'SET NULL',
    });

    await queryInterface.addIndex('notifications', ['user_id', 'actor_id'], {
      name: 'idx_notifications_user_actor',
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.removeIndex('notifications', 'idx_notifications_user_actor');
    await queryInterface.removeColumn('notifications', 'actor_id');
    await queryInterface.changeColumn('notifications', 'category', {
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
    });
  },
};
