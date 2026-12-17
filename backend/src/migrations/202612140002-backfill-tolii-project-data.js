const { QueryTypes } = require('sequelize');

const DEFAULT_TOLII_MODULES = JSON.stringify([
  'Authentication',
  'Booking',
  'Payments',
  'Activities',
  'Community',
  'Cafe',
  'Profile',
  'Notifications',
]);

function mapGlobalRoleToToliiProjectRole(globalRole) {
  if (globalRole === 'Administrator') return 'Project Admin';
  if (globalRole === 'Tester') return 'Tester';
  return 'Developer';
}

async function assertSafeToliiRollback(queryInterface) {
  const projects = await queryInterface.sequelize.query(
    'SELECT id, project_key FROM projects',
    { type: QueryTypes.SELECT }
  );

  if (projects.length === 0) {
    return null;
  }
  if (projects.length > 1 || projects[0].project_key !== 'TOLII') {
    throw new Error(
      `Rollback blocked: found ${projects.length} project(s) (${projects
        .map((p) => p.project_key)
        .join(', ')}). Only a sole TOLII project can be safely rolled back.`
    );
  }

  const toliiId = projects[0].id;

  const [memberMismatch] = await queryInterface.sequelize.query(
    `SELECT COUNT(*) AS cnt
     FROM project_members pm
     LEFT JOIN projects p ON p.id = pm.project_id
     LEFT JOIN users u ON u.id = pm.user_id
     WHERE p.id IS NULL OR u.id IS NULL OR pm.project_id != :toliiId`,
    { replacements: { toliiId }, type: QueryTypes.SELECT }
  );
  if (Number(memberMismatch.cnt) > 0) {
    throw new Error('Rollback blocked: project_members contains non-TOLII or orphaned rows.');
  }

  const users = await queryInterface.sequelize.query('SELECT id, role FROM users', {
    type: QueryTypes.SELECT,
  });
  const members = await queryInterface.sequelize.query(
    'SELECT user_id, project_role FROM project_members WHERE project_id = :toliiId',
    { replacements: { toliiId }, type: QueryTypes.SELECT }
  );
  if (members.length !== users.length) {
    throw new Error(
      `Rollback blocked: TOLII project_members count (${members.length}) differs from users count (${users.length}).`
    );
  }
  const roleByUserId = new Map(users.map((u) => [u.id, mapGlobalRoleToToliiProjectRole(u.role)]));
  for (const m of members) {
    if (roleByUserId.get(m.user_id) !== m.project_role) {
      throw new Error(
        `Rollback blocked: TOLII membership role changed for user_id=${m.user_id} (current=${m.project_role}).`
      );
    }
  }

  const nonNullChecks = [
    { table: 'tickets', allowNull: false },
    { table: 'releases', allowNull: false },
    { table: 'activities', allowNull: true },
    { table: 'notifications', allowNull: true },
    { table: 'whatsapp_settings', allowNull: true },
    { table: 'whatsapp_outbox', allowNull: true },
  ];
  for (const { table, allowNull } of nonNullChecks) {
    const whereClause = allowNull
      ? 'project_id IS NOT NULL AND project_id != :toliiId'
      : 'project_id IS NULL OR project_id != :toliiId';
    const [row] = await queryInterface.sequelize.query(
      `SELECT COUNT(*) AS cnt FROM ${table} WHERE ${whereClause}`,
      { replacements: { toliiId }, type: QueryTypes.SELECT }
    );
    if (Number(row.cnt) > 0) {
      throw new Error(`Rollback blocked: ${table} has ${row.cnt} non-TOLII or invalid row(s).`);
    }
  }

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
      throw new Error(
        `Rollback blocked: ${table} has ${row.cnt} orphaned or non-TOLII ticket child row(s).`
      );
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
    throw new Error(`Rollback blocked: ticket_links has ${badLinks.cnt} orphaned/non-TOLII row(s).`);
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
    throw new Error(
      `Rollback blocked: release_tickets has ${badReleaseTickets.cnt} orphaned/non-TOLII row(s).`
    );
  }

  return toliiId;
}

module.exports = {
  async up(queryInterface) {
    const countOf = async (table, transaction) => {
      const [row] = await queryInterface.sequelize.query(
        `SELECT COUNT(*) AS cnt FROM ${table}`,
        { type: QueryTypes.SELECT, transaction }
      );
      return Number(row.cnt || 0);
    };

    const preCounts = {
      users: await countOf('users'),
      tickets: await countOf('tickets'),
      releases: await countOf('releases'),
      activities: await countOf('activities'),
      notifications: await countOf('notifications'),
      whatsapp_settings: await countOf('whatsapp_settings'),
      whatsapp_outbox: await countOf('whatsapp_outbox'),
    };

    const [dupSeq] = await queryInterface.sequelize.query(
      'SELECT sequence_number, COUNT(*) AS cnt FROM tickets GROUP BY sequence_number HAVING cnt > 1',
      { type: QueryTypes.SELECT }
    );
    if (dupSeq) {
      throw new Error(`Cannot backfill: duplicate tickets.sequence_number=${dupSeq.sequence_number}`);
    }

    const [dupBuild] = await queryInterface.sequelize.query(
      'SELECT build_number, COUNT(*) AS cnt FROM releases GROUP BY build_number HAVING cnt > 1',
      { type: QueryTypes.SELECT }
    );
    if (dupBuild) {
      throw new Error(`Cannot backfill: duplicate releases.build_number=${dupBuild.build_number}`);
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      let [tolii] = await queryInterface.sequelize.query(
        "SELECT id FROM projects WHERE project_key = 'TOLII'",
        { type: QueryTypes.SELECT, transaction }
      );

      if (!tolii) {
        const [firstAdmin] = await queryInterface.sequelize.query(
          "SELECT id FROM users WHERE role = 'Administrator' ORDER BY id ASC LIMIT 1",
          { type: QueryTypes.SELECT, transaction }
        );

        await queryInterface.sequelize.query(
          `INSERT INTO projects
             (project_key, name, description, status, default_priority, modules_json, created_by_id, created_at, updated_at)
           VALUES
             ('TOLII', 'TOLII', 'Primary TOLII team workspace project', 'Active', 'MEDIUM', :modulesJson, :createdById, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
          {
            replacements: {
              modulesJson: DEFAULT_TOLII_MODULES,
              createdById: firstAdmin ? firstAdmin.id : null,
            },
            transaction,
          }
        );

        [tolii] = await queryInterface.sequelize.query(
          "SELECT id FROM projects WHERE project_key = 'TOLII'",
          { type: QueryTypes.SELECT, transaction }
        );
      }

      const toliiId = tolii.id;

      const users = await queryInterface.sequelize.query(
        'SELECT id, role FROM users ORDER BY id ASC',
        { type: QueryTypes.SELECT, transaction }
      );
      for (const u of users) {
        const projectRole = mapGlobalRoleToToliiProjectRole(u.role);
        await queryInterface.sequelize.query(
          `INSERT IGNORE INTO project_members
             (project_id, user_id, project_role, added_by_id, created_at, updated_at)
           VALUES
             (:projectId, :userId, :projectRole, NULL, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))`,
          {
            replacements: { projectId: toliiId, userId: u.id, projectRole },
            transaction,
          }
        );
      }

      const backfillTables = [
        'tickets',
        'releases',
        'activities',
        'notifications',
        'whatsapp_settings',
        'whatsapp_outbox',
      ];
      for (const table of backfillTables) {
        await queryInterface.sequelize.query(
          `UPDATE ${table} SET project_id = :toliiId WHERE project_id IS NULL`,
          { replacements: { toliiId }, transaction }
        );
      }

      const [legacyCounter] = await queryInterface.sequelize.query(
        "SELECT last_sequence FROM ticket_counters WHERE counter_key = 'tickets'",
        { type: QueryTypes.SELECT, transaction }
      );
      const [maxTicketRow] = await queryInterface.sequelize.query(
        'SELECT COALESCE(MAX(sequence_number), 0) AS maxSeq FROM tickets WHERE project_id = :toliiId',
        { replacements: { toliiId }, type: QueryTypes.SELECT, transaction }
      );
      const targetSeq = Math.max(
        Number(legacyCounter?.last_sequence || 0),
        Number(maxTicketRow?.maxSeq || 0)
      );
      const projectCounterKey = `project:${toliiId}:tickets`;
      await queryInterface.sequelize.query(
        `INSERT INTO ticket_counters (counter_key, last_sequence, created_at, updated_at)
         VALUES (:counterKey, :lastSequence, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE
           last_sequence = GREATEST(last_sequence, VALUES(last_sequence)),
           updated_at = CURRENT_TIMESTAMP(3)`,
        {
          replacements: { counterKey: projectCounterKey, lastSequence: targetSeq },
          transaction,
        }
      );

      // Post-migration validation inside transaction
      for (const [table, expected] of Object.entries(preCounts)) {
        const actual = await countOf(table, transaction);
        if (actual !== expected) {
          throw new Error(`Validation failed: ${table} count changed (${expected} -> ${actual})`);
        }
      }

      const [nullTickets] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM tickets WHERE project_id IS NULL',
        { type: QueryTypes.SELECT, transaction }
      );
      const [nullReleases] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM releases WHERE project_id IS NULL',
        { type: QueryTypes.SELECT, transaction }
      );
      if (Number(nullTickets.cnt) > 0 || Number(nullReleases.cnt) > 0) {
        throw new Error('Validation failed: NULL project_id remains in tickets or releases.');
      }

      const [orphanTickets] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM tickets t LEFT JOIN projects p ON p.id = t.project_id WHERE p.id IS NULL',
        { type: QueryTypes.SELECT, transaction }
      );
      const [orphanReleases] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM releases r LEFT JOIN projects p ON p.id = r.project_id WHERE p.id IS NULL',
        { type: QueryTypes.SELECT, transaction }
      );
      if (Number(orphanTickets.cnt) > 0 || Number(orphanReleases.cnt) > 0) {
        throw new Error('Validation failed: orphaned project_id in tickets or releases.');
      }

      const [badActivity] = await queryInterface.sequelize.query(
        `SELECT COUNT(*) AS cnt
         FROM activities a
         LEFT JOIN tickets t ON t.id = a.ticket_ref_id
         WHERE a.ticket_ref_id IS NOT NULL
           AND (t.id IS NULL OR a.project_id IS NULL OR a.project_id != t.project_id)`,
        { type: QueryTypes.SELECT, transaction }
      );
      if (Number(badActivity.cnt) > 0) {
        throw new Error('Validation failed: activities.project_id mismatch with referenced ticket.');
      }

      const [memberCount] = await queryInterface.sequelize.query(
        'SELECT COUNT(*) AS cnt FROM project_members WHERE project_id = :toliiId',
        { replacements: { toliiId }, type: QueryTypes.SELECT, transaction }
      );
      if (Number(memberCount.cnt) !== preCounts.users) {
        throw new Error(
          `Validation failed: TOLII project_members (${memberCount.cnt}) != users (${preCounts.users}).`
        );
      }
    });
  },

  async down(queryInterface) {
    const toliiId = await assertSafeToliiRollback(queryInterface);
    if (!toliiId) {
      return;
    }

    await queryInterface.sequelize.transaction(async (transaction) => {
      const tables = [
        'tickets',
        'releases',
        'activities',
        'notifications',
        'whatsapp_settings',
        'whatsapp_outbox',
      ];
      for (const table of tables) {
        await queryInterface.sequelize.query(
          `UPDATE ${table} SET project_id = NULL WHERE project_id = :toliiId`,
          { replacements: { toliiId }, transaction }
        );
      }

      await queryInterface.sequelize.query(
        'DELETE FROM ticket_counters WHERE counter_key = :counterKey',
        { replacements: { counterKey: `project:${toliiId}:tickets` }, transaction }
      );
      await queryInterface.sequelize.query(
        'DELETE FROM project_members WHERE project_id = :toliiId',
        { replacements: { toliiId }, transaction }
      );
      await queryInterface.sequelize.query('DELETE FROM projects WHERE id = :toliiId', {
        replacements: { toliiId },
        transaction,
      });
    });
  },
};
