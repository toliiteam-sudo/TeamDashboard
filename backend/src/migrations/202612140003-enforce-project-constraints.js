const { QueryTypes } = require('sequelize');

async function hasIndex(queryInterface, tableName, indexName) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS cnt
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :tableName
       AND INDEX_NAME = :indexName`,
    { replacements: { tableName, indexName } }
  );
  return Number(rows[0]?.cnt || 0) > 0;
}

async function hasForeignKey(queryInterface, tableName, constraintName) {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS cnt
     FROM information_schema.KEY_COLUMN_USAGE
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = :tableName
       AND CONSTRAINT_NAME = :constraintName
       AND REFERENCED_TABLE_NAME IS NOT NULL`,
    { replacements: { tableName, constraintName } }
  );
  return Number(rows[0]?.cnt || 0) > 0;
}

async function addForeignKeyIfMissing(queryInterface, opts) {
  if (!(await hasForeignKey(queryInterface, opts.table, opts.name))) {
    await queryInterface.addConstraint(opts.table, {
      fields: [opts.column],
      type: 'foreign key',
      name: opts.name,
      references: { table: opts.refTable, field: opts.refColumn },
      onDelete: opts.onDelete,
      onUpdate: 'CASCADE',
    });
  }
}

async function removeForeignKeyIfPresent(queryInterface, table, name) {
  if (await hasForeignKey(queryInterface, table, name)) {
    await queryInterface.removeConstraint(table, name);
  }
}

const FOREIGN_KEYS = [
  {
    table: 'projects',
    column: 'created_by_id',
    name: 'fk_projects_created_by',
    refTable: 'users',
    refColumn: 'id',
    onDelete: 'SET NULL',
  },
  {
    table: 'project_members',
    column: 'project_id',
    name: 'fk_project_members_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'project_members',
    column: 'user_id',
    name: 'fk_project_members_user',
    refTable: 'users',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'project_members',
    column: 'added_by_id',
    name: 'fk_project_members_added_by',
    refTable: 'users',
    refColumn: 'id',
    onDelete: 'SET NULL',
  },
  {
    table: 'tickets',
    column: 'project_id',
    name: 'fk_tickets_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'releases',
    column: 'project_id',
    name: 'fk_releases_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'activities',
    column: 'project_id',
    name: 'fk_activities_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'notifications',
    column: 'project_id',
    name: 'fk_notifications_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'whatsapp_settings',
    column: 'project_id',
    name: 'fk_whatsapp_settings_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
  {
    table: 'whatsapp_outbox',
    column: 'project_id',
    name: 'fk_whatsapp_outbox_project',
    refTable: 'projects',
    refColumn: 'id',
    onDelete: 'RESTRICT',
  },
];

async function assertSafeConstraintRollback(queryInterface) {
  const projects = await queryInterface.sequelize.query(
    'SELECT id, project_key FROM projects',
    { type: QueryTypes.SELECT }
  );
  if (projects.length > 1 || (projects.length === 1 && projects[0].project_key !== 'TOLII')) {
    throw new Error('Rollback blocked: non-TOLII projects exist.');
  }

  const [dupSeq] = await queryInterface.sequelize.query(
    'SELECT sequence_number, COUNT(*) AS cnt FROM tickets GROUP BY sequence_number HAVING cnt > 1',
    { type: QueryTypes.SELECT }
  );
  if (dupSeq) {
    throw new Error(
      `Rollback blocked: cross-project duplicate sequence_number=${dupSeq.sequence_number} exists.`
    );
  }

  const [dupBuild] = await queryInterface.sequelize.query(
    'SELECT build_number, COUNT(*) AS cnt FROM releases GROUP BY build_number HAVING cnt > 1',
    { type: QueryTypes.SELECT }
  );
  if (dupBuild) {
    throw new Error(
      `Rollback blocked: cross-project duplicate build_number=${dupBuild.build_number} exists.`
    );
  }

  if (projects.length === 1) {
    const toliiId = projects[0].id;
    const dependentTicketTables = [
      'ticket_assignees',
      'ticket_comments',
      'ticket_attachments',
      'ticket_activity_history',
    ];
    for (const table of dependentTicketTables) {
      const [row] = await queryInterface.sequelize.query(
        `SELECT COUNT(*) AS cnt
         FROM ${table} d
         LEFT JOIN tickets t ON t.id = d.ticket_id
         WHERE t.id IS NULL OR t.project_id != :toliiId`,
        { replacements: { toliiId }, type: QueryTypes.SELECT }
      );
      if (Number(row.cnt) > 0) {
        throw new Error(`Rollback blocked: ${table} has orphaned or non-TOLII rows.`);
      }
    }

    const [badLinks] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS cnt
       FROM ticket_links l
       LEFT JOIN tickets s ON s.id = l.source_ticket_id
       LEFT JOIN tickets t ON t.id = l.target_ticket_id
       WHERE s.id IS NULL OR t.id IS NULL OR s.project_id != :toliiId OR t.project_id != :toliiId`,
      { replacements: { toliiId }, type: QueryTypes.SELECT }
    );
    if (Number(badLinks.cnt) > 0) {
      throw new Error('Rollback blocked: ticket_links has orphaned or non-TOLII rows.');
    }

    const [badReleaseTickets] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS cnt
       FROM release_tickets rt
       LEFT JOIN releases r ON r.id = rt.release_id
       LEFT JOIN tickets t ON t.id = rt.ticket_id
       WHERE r.id IS NULL OR t.id IS NULL OR r.project_id != :toliiId OR t.project_id != :toliiId`,
      { replacements: { toliiId }, type: QueryTypes.SELECT }
    );
    if (Number(badReleaseTickets.cnt) > 0) {
      throw new Error('Rollback blocked: release_tickets has orphaned or non-TOLII rows.');
    }
  }
}

module.exports = {
  async up(queryInterface, Sequelize) {
    const [nullTickets] = await queryInterface.sequelize.query(
      'SELECT COUNT(*) AS cnt FROM tickets WHERE project_id IS NULL',
      { type: QueryTypes.SELECT }
    );
    const [nullReleases] = await queryInterface.sequelize.query(
      'SELECT COUNT(*) AS cnt FROM releases WHERE project_id IS NULL',
      { type: QueryTypes.SELECT }
    );
    if (Number(nullTickets.cnt) > 0 || Number(nullReleases.cnt) > 0) {
      throw new Error('Pre-check failed: tickets or releases contain NULL project_id.');
    }

    await queryInterface.changeColumn('tickets', 'project_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: false,
    });
    await queryInterface.changeColumn('releases', 'project_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: false,
    });

    for (const fk of FOREIGN_KEYS) {
      await addForeignKeyIfMissing(queryInterface, fk);
    }

    if (await hasIndex(queryInterface, 'tickets', 'sequence_number')) {
      await queryInterface.removeIndex('tickets', 'sequence_number');
    }
    if (!(await hasIndex(queryInterface, 'tickets', 'uq_tickets_project_sequence'))) {
      await queryInterface.addConstraint('tickets', {
        fields: ['project_id', 'sequence_number'],
        type: 'unique',
        name: 'uq_tickets_project_sequence',
      });
    }

    if (await hasIndex(queryInterface, 'releases', 'build_number')) {
      await queryInterface.removeIndex('releases', 'build_number');
    }
    if (!(await hasIndex(queryInterface, 'releases', 'uq_releases_project_build'))) {
      await queryInterface.addConstraint('releases', {
        fields: ['project_id', 'build_number'],
        type: 'unique',
        name: 'uq_releases_project_build',
      });
    }

    if (!(await hasIndex(queryInterface, 'tickets', 'idx_tickets_project_status_updated'))) {
      await queryInterface.addIndex('tickets', ['project_id', 'status', 'updated_at'], {
        name: 'idx_tickets_project_status_updated',
      });
    }
    if (!(await hasIndex(queryInterface, 'tickets', 'idx_tickets_project_module'))) {
      await queryInterface.addIndex('tickets', ['project_id', 'module'], {
        name: 'idx_tickets_project_module',
      });
    }
    if (!(await hasIndex(queryInterface, 'releases', 'idx_releases_project_current_build'))) {
      await queryInterface.addIndex('releases', ['project_id', 'is_current', 'build_number'], {
        name: 'idx_releases_project_current_build',
      });
    }
    if (!(await hasIndex(queryInterface, 'activities', 'idx_activities_project_created'))) {
      await queryInterface.addIndex('activities', ['project_id', 'created_at'], {
        name: 'idx_activities_project_created',
      });
    }
    if (!(await hasIndex(queryInterface, 'notifications', 'idx_notifications_user_project_read'))) {
      await queryInterface.addIndex('notifications', ['user_id', 'project_id', 'read', 'created_at'], {
        name: 'idx_notifications_user_project_read',
      });
    }
  },

  async down(queryInterface, Sequelize) {
    await assertSafeConstraintRollback(queryInterface);

    for (const fk of [...FOREIGN_KEYS].reverse()) {
      await removeForeignKeyIfPresent(queryInterface, fk.table, fk.name);
    }

    const dropIndexes = [
      ['notifications', 'idx_notifications_user_project_read'],
      ['activities', 'idx_activities_project_created'],
      ['releases', 'idx_releases_project_current_build'],
      ['tickets', 'idx_tickets_project_module'],
      ['tickets', 'idx_tickets_project_status_updated'],
    ];
    for (const [table, idx] of dropIndexes) {
      if (await hasIndex(queryInterface, table, idx)) {
        await queryInterface.removeIndex(table, idx);
      }
    }

    if (await hasIndex(queryInterface, 'releases', 'uq_releases_project_build')) {
      await queryInterface.removeConstraint('releases', 'uq_releases_project_build');
    }
    if (!(await hasIndex(queryInterface, 'releases', 'build_number'))) {
      await queryInterface.addConstraint('releases', {
        fields: ['build_number'],
        type: 'unique',
        name: 'build_number',
      });
    }

    if (await hasIndex(queryInterface, 'tickets', 'uq_tickets_project_sequence')) {
      await queryInterface.removeConstraint('tickets', 'uq_tickets_project_sequence');
    }
    if (!(await hasIndex(queryInterface, 'tickets', 'sequence_number'))) {
      await queryInterface.addConstraint('tickets', {
        fields: ['sequence_number'],
        type: 'unique',
        name: 'sequence_number',
      });
    }

    await queryInterface.changeColumn('releases', 'project_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: true,
    });
    await queryInterface.changeColumn('tickets', 'project_id', {
      type: Sequelize.INTEGER.UNSIGNED,
      allowNull: true,
    });
  },
};
