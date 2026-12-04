require('dotenv').config();
const fs = require('fs');
const path = require('path');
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
} = require('../models/sql');

function getLatestBackupDir() {
  const backupsRoot = path.resolve(__dirname, '..', '..', 'backups');
  if (!fs.existsSync(backupsRoot)) {
    throw new Error(`Backups directory not found: ${backupsRoot}`);
  }
  const dirs = fs
    .readdirSync(backupsRoot)
    .filter((name) => name.startsWith('mysql-') && fs.statSync(path.join(backupsRoot, name)).isDirectory())
    .sort();
  if (dirs.length === 0) {
    throw new Error('No mysql-* backup directories found.');
  }
  return path.join(backupsRoot, dirs[dirs.length - 1]);
}

function readJsonTable(dir, tableName) {
  const filePath = path.join(dir, `${tableName}.json`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing backup table file: ${filePath}`);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(parsed)) {
    throw new Error(`Invalid array payload in ${tableName}.json`);
  }
  return parsed;
}

const TABLES_IN_ORDER = [
  { name: 'users', model: User },
  { name: 'workspace_settings', model: WorkspaceSettings },
  { name: 'releases', model: Release },
  { name: 'tickets', model: Ticket },
  { name: 'ticket_assignees', model: TicketAssignee },
  { name: 'ticket_comments', model: TicketComment },
  { name: 'ticket_attachments', model: TicketAttachment },
  { name: 'ticket_activity_history', model: TicketActivityHistory },
  { name: 'release_tickets', model: ReleaseTicket },
  { name: 'activities', model: Activity },
  { name: 'notifications', model: Notification },
  { name: 'ticket_counters', model: TicketCounter },
];

async function run() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const backupIdx = args.indexOf('--backup');
  const backupDir =
    backupIdx >= 0 && args[backupIdx + 1]
      ? path.resolve(args[backupIdx + 1])
      : getLatestBackupDir();

  const data = {};
  const counts = {};
  for (const t of TABLES_IN_ORDER) {
    data[t.name] = readJsonTable(backupDir, t.name);
    counts[t.name] = data[t.name].length;
  }

  console.log(`Source backup: ${backupDir}`);
  console.log('Backup row counts:', JSON.stringify(counts));

  await sequelize.authenticate();
  const [verRows] = await sequelize.query('SELECT VERSION() AS version');
  console.log(`Target DB connected (${verRows[0].version}) -> ${process.env.DB_NAME || 'tolii_workspace'}`);

  const existingUsers = await User.count();
  const existingTickets = await Ticket.count();
  if ((existingUsers > 0 || existingTickets > 0) && !force && !dryRun) {
    throw new Error(
      `Target database already has users (${existingUsers}) or tickets (${existingTickets}). Refusing to overwrite without --force.`
    );
  }

  if (dryRun) {
    console.log('Dry-run complete: backup files parsed and target connection verified cleanly.');
    return;
  }

  await sequelize.transaction(async (t) => {
    if (force) {
      for (const tbl of [...TABLES_IN_ORDER].reverse()) {
        await tbl.model.destroy({ where: {}, transaction: t });
      }
    }

    for (const tbl of TABLES_IN_ORDER) {
      const rows = data[tbl.name];
      if (rows.length > 0) {
        if (tbl.name === 'ticket_counters') {
          await tbl.model.bulkCreate(rows, {
            transaction: t,
            validate: false,
            updateOnDuplicate: ['lastSequence', 'updatedAt'],
          });
        } else {
          await tbl.model.bulkCreate(rows, { transaction: t, validate: false });
        }
      }
    }
  });

  // Verify post-import counts match backup
  const actualCounts = {};
  for (const tbl of TABLES_IN_ORDER) {
    actualCounts[tbl.name] = await tbl.model.count();
    if (actualCounts[tbl.name] !== counts[tbl.name]) {
      throw new Error(
        `Count mismatch for ${tbl.name}: expected ${counts[tbl.name]}, got ${actualCounts[tbl.name]}`
      );
    }
  }

  console.log('Migration verified cleanly! Target row counts:', JSON.stringify(actualCounts));
}

run()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Backup restore failed:', err.parent?.sqlMessage || err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
