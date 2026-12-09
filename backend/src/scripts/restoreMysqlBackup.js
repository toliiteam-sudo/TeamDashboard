const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
require('dotenv').config();
const fs = require('fs');
const {
  sequelize,
  User,
  Ticket,
  TicketAssignee,
  TicketComment,
  TicketAttachment,
  TicketActivityHistory,
  Release,
  ReleaseTicket,
  Activity,
  Notification,
  WorkspaceSettings,
  TicketCounter,
  TicketLink,
} = require('../models/sql');
const { uploadsDir } = require('../services/objectStorage');

const TABLES_IN_ORDER = [
  { name: 'users', model: User, pk: 'id' },
  { name: 'workspace_settings', model: WorkspaceSettings, pk: 'id' },
  { name: 'releases', model: Release, pk: 'id' },
  { name: 'tickets', model: Ticket, pk: 'id' },
  { name: 'ticket_assignees', model: TicketAssignee, pk: 'id' },
  { name: 'ticket_comments', model: TicketComment, pk: 'id' },
  { name: 'ticket_attachments', model: TicketAttachment, pk: 'id' },
  { name: 'ticket_activity_history', model: TicketActivityHistory, pk: 'id' },
  { name: 'release_tickets', model: ReleaseTicket, pk: 'id' },
  { name: 'ticket_links', model: TicketLink, pk: 'id', optionalIfMissingInLegacyManifest: true },
  { name: 'activities', model: Activity, pk: 'id' },
  { name: 'notifications', model: Notification, pk: 'id' },
  { name: 'ticket_counters', model: TicketCounter, pk: 'counterKey' },
];

function getLatestBackupDir() {
  const backupsRoot = path.resolve(__dirname, '..', '..', 'backups');
  if (!fs.existsSync(backupsRoot)) {
    throw new Error(`Backups directory not found: ${backupsRoot}`);
  }

  const candidates = fs
    .readdirSync(backupsRoot)
    .map((name) => {
      const fullPath = path.join(backupsRoot, name);
      if (!fs.statSync(fullPath).isDirectory()) return null;
      const manifestPath = path.join(fullPath, 'manifest.json');
      if (!fs.existsSync(manifestPath) && !name.startsWith('mysql-') && !name.startsWith('tidb-prod-')) {
        return null;
      }
      let sortKey = name;
      if (fs.existsSync(manifestPath)) {
        try {
          const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          if (manifest.createdAt) {
            sortKey = String(manifest.createdAt);
          }
        } catch {
          // Fall back to directory name
        }
      }
      return { name, fullPath, sortKey };
    })
    .filter(Boolean)
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  if (candidates.length === 0) {
    throw new Error('No backup directories (tidb-prod-* or mysql-*) found.');
  }
  return candidates[candidates.length - 1].fullPath;
}

function readManifest(dir) {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

function readJsonTable(dir, tbl, manifest) {
  const filePath = path.join(dir, `${tbl.name}.json`);
  if (!fs.existsSync(filePath)) {
    const listedInManifest =
      manifest?.counts && Object.prototype.hasOwnProperty.call(manifest.counts, tbl.name);
    if (tbl.optionalIfMissingInLegacyManifest && !listedInManifest) {
      return { rows: [], missingLegacyOptional: true };
    }
    throw new Error(`Missing backup table file: ${filePath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid array payload in ${tbl.name}.json`);
  }
  return { rows: parsed, missingLegacyOptional: false };
}

function validateBackupIntegrity(data, manifest, counts) {
  const warnings = [];
  const errors = [];

  if (manifest?.counts) {
    for (const [tableName, expectedCount] of Object.entries(manifest.counts)) {
      if (counts[tableName] !== expectedCount) {
        errors.push(
          `Manifest count mismatch for ${tableName}: manifest=${expectedCount}, file=${counts[tableName]}`
        );
      }
    }
  } else {
    warnings.push('No manifest.json found in backup directory.');
  }

  for (const tbl of TABLES_IN_ORDER) {
    const seen = new Set();
    for (const row of data[tbl.name]) {
      const key = row[tbl.pk];
      if (key === undefined || key === null) {
        errors.push(`Missing primary key (${tbl.pk}) in ${tbl.name}`);
        break;
      }
      if (seen.has(key)) {
        errors.push(`Duplicate primary key (${tbl.pk}=${key}) in ${tbl.name}`);
        break;
      }
      seen.add(key);
    }
  }

  const userIds = new Set(data.users.map((u) => u.id));
  const ticketIds = new Set(data.tickets.map((t) => t.id));
  const releaseIds = new Set(data.releases.map((r) => r.id));
  const commentIds = new Set(data.ticket_comments.map((c) => c.id));

  for (const t of data.tickets) {
    if (t.reporterId != null && !userIds.has(t.reporterId)) {
      errors.push(`Ticket ${t.id} references missing reporterId ${t.reporterId}`);
    }
    if (t.parentId != null && !ticketIds.has(t.parentId)) {
      errors.push(`Ticket ${t.id} references missing parentId ${t.parentId}`);
    }
  }
  for (const link of data.ticket_links) {
    if (!ticketIds.has(link.sourceTicketId) || !ticketIds.has(link.targetTicketId)) {
      errors.push(`TicketLink ${link.id} references missing source/target ticket`);
    }
  }
  for (const ta of data.ticket_assignees) {
    if (!ticketIds.has(ta.ticketId) || !userIds.has(ta.userId)) {
      errors.push(`TicketAssignee ${ta.id} references missing ticket/user`);
    }
  }
  for (const tc of data.ticket_comments) {
    if (!ticketIds.has(tc.ticketId) || (tc.authorId != null && !userIds.has(tc.authorId))) {
      errors.push(`TicketComment ${tc.id} references missing ticket/author`);
    }
  }
  for (const att of data.ticket_attachments) {
    if (!ticketIds.has(att.ticketId)) {
      errors.push(`TicketAttachment ${att.id} references missing ticketId ${att.ticketId}`);
    }
    if (att.commentId != null && !commentIds.has(att.commentId)) {
      errors.push(`TicketAttachment ${att.id} references missing commentId ${att.commentId}`);
    }
  }
  for (const rt of data.release_tickets) {
    if (!releaseIds.has(rt.releaseId) || !ticketIds.has(rt.ticketId)) {
      errors.push(`ReleaseTicket ${rt.id} references missing release/ticket`);
    }
  }

  let localFilesFound = 0;
  const missingLocalFiles = [];
  for (const att of data.ticket_attachments) {
    const safeName = path.basename(String(att.filename || ''));
    const fullPath = path.join(uploadsDir, safeName);
    if (safeName && fs.existsSync(fullPath)) {
      localFilesFound += 1;
    } else {
      missingLocalFiles.push(safeName || String(att.id));
    }
  }
  if (missingLocalFiles.length > 0) {
    warnings.push(
      `${missingLocalFiles.length} attachment file(s) not yet present in ${uploadsDir}: ${missingLocalFiles.join(', ')}`
    );
  }

  return {
    errors,
    warnings,
    attachmentCheck: {
      totalMetadata: data.ticket_attachments.length,
      localFilesFound,
      missingLocalFiles,
    },
  };
}

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const backupIdx = args.indexOf('--backup');
  const backupDir =
    backupIdx >= 0 && args[backupIdx + 1]
      ? path.resolve(args[backupIdx + 1])
      : getLatestBackupDir();

  const manifest = readManifest(backupDir);
  const data = {};
  const counts = {};
  const legacyMissingTables = [];

  for (const tbl of TABLES_IN_ORDER) {
    const { rows, missingLegacyOptional } = readJsonTable(backupDir, tbl, manifest);
    data[tbl.name] = rows;
    counts[tbl.name] = rows.length;
    if (missingLegacyOptional) {
      legacyMissingTables.push(tbl.name);
    }
  }

  const integrity = validateBackupIntegrity(data, manifest, counts);
  if (integrity.errors.length > 0) {
    throw new Error(`Backup integrity check failed:\n- ${integrity.errors.join('\n- ')}`);
  }

  await sequelize.authenticate();
  const [verRows] = await sequelize.query('SELECT VERSION() AS version');

  const existingCounts = {};
  let totalExisting = 0;
  for (const tbl of TABLES_IN_ORDER) {
    const c = await tbl.model.count();
    existingCounts[tbl.name] = c;
    totalExisting += c;
  }

  const nonCounterExisting = Object.entries(existingCounts)
    .filter(([name]) => name !== 'ticket_counters')
    .reduce((sum, [, c]) => sum + c, 0);

  let isOnlyDefaultSeedCounter = false;
  if (nonCounterExisting === 0 && existingCounts.ticket_counters === 1) {
    const counterRows = await TicketCounter.findAll({ raw: true });
    isOnlyDefaultSeedCounter =
      counterRows.length === 1 &&
      counterRows[0].counterKey === 'tickets' &&
      Number(counterRows[0].lastSequence) === 0;
  }

  if (totalExisting > 0 && !isOnlyDefaultSeedCounter && !force && !dryRun) {
    throw new Error(
      `Target database is not empty (${totalExisting} existing rows). Refusing to overwrite without --force.`
    );
  }

  if (!dryRun) {
    await sequelize.transaction(async (t) => {
      if (force) {
        await Ticket.update({ parentId: null }, { where: {}, transaction: t });
        for (const tbl of [...TABLES_IN_ORDER].reverse()) {
          await tbl.model.destroy({ where: {}, transaction: t });
        }
      }

      for (const tbl of TABLES_IN_ORDER) {
        const rows = data[tbl.name];
        if (rows.length === 0) continue;

        if (tbl.name === 'tickets') {
          const parentLinks = rows
            .filter((r) => r.parentId !== null && r.parentId !== undefined)
            .map((r) => ({ id: r.id, parentId: r.parentId }));
          const rowsWithoutParent = rows.map((r) => ({ ...r, parentId: null }));
          await Ticket.bulkCreate(rowsWithoutParent, { transaction: t, validate: false });
          for (const link of parentLinks) {
            await Ticket.update(
              { parentId: link.parentId },
              { where: { id: link.id }, transaction: t }
            );
          }
        } else if (tbl.name === 'ticket_counters') {
          await TicketCounter.bulkCreate(rows, {
            transaction: t,
            validate: false,
            updateOnDuplicate: ['lastSequence', 'createdAt', 'updatedAt'],
          });
        } else {
          await tbl.model.bulkCreate(rows, { transaction: t, validate: false });
        }
      }
    });
  }

  const targetCounts = {};
  if (!dryRun) {
    for (const tbl of TABLES_IN_ORDER) {
      targetCounts[tbl.name] = await tbl.model.count();
      if (targetCounts[tbl.name] !== counts[tbl.name]) {
        throw new Error(
          `Post-restore count mismatch for ${tbl.name}: expected ${counts[tbl.name]}, got ${targetCounts[tbl.name]}`
        );
      }
    }
  }

  const report = {
    mode: dryRun ? 'DRY_RUN' : 'RESTORE',
    status: 'SUCCESS',
    sourceBackup: backupDir,
    backupCreatedAt: manifest?.createdAt || null,
    targetDatabase: process.env.DB_NAME || 'tolii_workspace',
    mysqlVersion: verRows[0].version,
    legacyMissingTables,
    backupCounts: counts,
    existingTargetCounts: existingCounts,
    restoredTargetCounts: dryRun ? null : targetCounts,
    attachmentCheck: integrity.attachmentCheck,
    warnings: integrity.warnings,
  };

  console.log('=== MYSQL RESTORE REPORT ===');
  console.log(JSON.stringify(report, null, 2));
}

run()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Backup restore failed:', err.parent?.sqlMessage || err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
