module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('users', 'whatsapp_phone', {
      type: Sequelize.STRING(24),
      allowNull: false,
      defaultValue: '',
    });

    await queryInterface.addColumn('whatsapp_outbox', 'mentions_json', {
      type: Sequelize.TEXT,
      allowNull: false,
      defaultValue: '[]',
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('whatsapp_outbox', 'mentions_json');
    await queryInterface.removeColumn('users', 'whatsapp_phone');
  },
};
