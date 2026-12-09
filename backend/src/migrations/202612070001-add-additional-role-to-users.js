const { QueryTypes } = require('sequelize');

const TARGET_ROLE_UPDATES = [
  {
    label: 'Kuldip',
    email: 'kudu123@gmail.com',
    role: 'Administrator',
    additionalRole: 'Tester',
  },
  {
    label: 'Hetal',
    email: 'hetaldbaraiya@gmail.com',
    role: 'Tester',
    additionalRole: 'Administrator',
  },
  {
    label: 'Vatsal',
    email: 'vatsalgames07@gmail.com',
    role: 'Tester',
    additionalRole: 'Administrator',
  },
];

module.exports = {
  async up(queryInterface, Sequelize) {
    // 1. MySQL/TiDB DDL causes an implicit commit, so run addColumn outside the DML transaction
    //    and guard with describeTable() so re-running after a DML failure recovers cleanly.
    const tableDefinition = await queryInterface.describeTable('users');
    if (!tableDefinition.additional_role) {
      await queryInterface.addColumn('users', 'additional_role', {
        type: Sequelize.ENUM('Administrator', 'Developer', 'Tester'),
        allowNull: true,
        defaultValue: null,
      });
    }

    // 2. Run all user verification and updates inside an atomic DML transaction.
    await queryInterface.sequelize.transaction(async (transaction) => {
      const [countRow] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM users',
        { type: QueryTypes.SELECT, transaction }
      );
      if (Number(countRow?.cnt || 0) === 0) {
        return;
      }

      for (const target of TARGET_ROLE_UPDATES) {
        const matches = await queryInterface.sequelize.query(
          'SELECT id, name, email, role, additional_role FROM users WHERE LOWER(TRIM(email)) = :email',
          {
            replacements: { email: target.email },
            type: QueryTypes.SELECT,
            transaction,
          }
        );

        if (matches.length !== 1) {
          throw new Error(
            `Expected exactly 1 user for ${target.label} (${target.email}), found ${matches.length}.`
          );
        }

        const [, metadata] = await queryInterface.sequelize.query(
          'UPDATE users SET role = :role, additional_role = :additionalRole WHERE id = :id',
          {
            replacements: {
              id: matches[0].id,
              role: target.role,
              additionalRole: target.additionalRole,
            },
            transaction,
          }
        );

        const affectedRows =
          typeof metadata === 'number'
            ? metadata
            : metadata && typeof metadata.affectedRows === 'number'
            ? metadata.affectedRows
            : null;

        if (affectedRows !== 1) {
          throw new Error(
            `Expected 1 affected row updating ${target.label} (id=${matches[0].id}), got ${affectedRows}.`
          );
        }

        const [updated] = await queryInterface.sequelize.query(
          'SELECT id, role, additional_role FROM users WHERE id = :id',
          {
            replacements: { id: matches[0].id },
            type: QueryTypes.SELECT,
            transaction,
          }
        );

        if (
          !updated ||
          updated.role !== target.role ||
          updated.additional_role !== target.additionalRole
        ) {
          throw new Error(
            `Post-update verification failed for ${target.label} (id=${matches[0].id}).`
          );
        }
      }
    });
  },

  async down(queryInterface) {
    const tableDefinition = await queryInterface.describeTable('users');
    if (tableDefinition.additional_role) {
      await queryInterface.removeColumn('users', 'additional_role');
    }
  },
};
