module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'users',
      {
        id: {
          type: Sequelize.INTEGER.UNSIGNED,
          autoIncrement: true,
          primaryKey: true,
        },
        name: {
          type: Sequelize.STRING(120),
          allowNull: false,
        },
        email: {
          type: Sequelize.STRING(191),
          allowNull: false,
          unique: true,
        },
        password_hash: {
          type: Sequelize.STRING(255),
          allowNull: false,
        },
        role: {
          type: Sequelize.ENUM('Administrator', 'Developer', 'Tester'),
          allowNull: false,
          defaultValue: 'Developer',
        },
        display_role: {
          type: Sequelize.STRING(100),
          allowNull: false,
          defaultValue: 'Team Member / Tester',
        },
        avatar_initial: {
          type: Sequelize.STRING(4),
          allowNull: false,
        },
        avatar_tone: {
          type: Sequelize.ENUM('blue', 'purple', 'green'),
          allowNull: false,
          defaultValue: 'blue',
        },
        is_active: {
          type: Sequelize.BOOLEAN,
          allowNull: false,
          defaultValue: true,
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
  },

  async down(queryInterface) {
    await queryInterface.dropTable('users');
  },
};
