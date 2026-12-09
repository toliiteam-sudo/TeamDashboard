const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env') });
require('dotenv').config();
const fs = require('fs');
const { Transaction } = require('sequelize');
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

const BACKUP_TABLES = [
  { name: 'users', model: User, orderBy: [['id', 'ASC']] },
  { name: 'workspace_settings', model: WorkspaceSettings, orderBy: [['id', 'ASC']] },
  { name: 'releases', model: Release, orderBy: [['id', 'ASC']] },
  { name: 'tickets', model: Ticket, orderBy: [['id', 'ASC']] },
  { name: 'ticket_assignees', model: TicketAssignee, orderBy: [['id', 'ASC']] },
  { name: 'ticket_comments', model: TicketComment, orderBy: [['id', 'ASC']] },
  { name: 'ticket_attachments', model: TicketAttachment, orderBy: [['id', 'ASC']] },
  { name: 'ticket_activity_history', model: TicketActivityHistory, orderBy: [['id', 'ASC']] },
  { name: 'release_tickets', model: ReleaseTicket, orderBy: [['id', 'ASC']] },
  { name: 'ticket_links', model: TicketLink, orderBy: [['id', 'ASC']] },
  { name: 'activities', model: Activity, orderBy: [['id', 'ASC']] },
  { name: 'notifications', model: Notification, orderBy: [['id', 'ASC']] },
  { name: 'ticket_counters', model: TicketCounter, orderBy: [['counterKey', 'ASC']] },
];

async function fetchTableRows(model, tableName, orderBy, transaction) {
  const tableDesc = await sequelize.getQueryInterface().describeTable(tableName, { transaction });
  const existingColumns = new Set(Object.keys(tableDesc));
  const attributes = Object.entries(model.rawAttributes)
    .filter(([, attr]) => existingColumns.has(attr.field || attr.fieldName))
    .map(([name]) => name);

  return model.findAll({
    attributes,
    ...(orderBy ? { order: orderBy } : {}),
    raw: true,
    transaction,
  });
}

async function backupMysql() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const prefixIdx = args.indexOf('--prefix');
  const prefix = prefixIdx >= 0 && args[prefixIdx + 1] ? args[prefixIdx + 1] : 'mysql';

  await sequelize.authenticate();

  const tables = await sequelize.transaction(
    { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ },
    async (transaction) => {
      const result = {};
      for (const tbl of BACKUP_TABLES) {
        result[tbl.name] = await fetchTableRows(tbl.model, tbl.name, tbl.orderBy, transaction);
      }
      return result;
    }
  );

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir =
    outIdx >= 0 && args[outIdx + 1]
      ? path.resolve(args[outIdx + 1])
      : path.join(__dirname, '..', '..', 'backups', `${prefix}-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const counts = {};
  let totalRecords = 0;
  for (const [name, rows] of Object.entries(tables)) {
    const filePath = path.join(backupDir, `${name}.json`);
    fs.writeFileSync(filePath, JSON.stringify(rows, null, 2), 'utf8');
    const verified = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(verified) || verified.length !== rows.length) {
      throw new Error(`MySQL backup verification failed for ${name}.json`);
    }
    counts[name] = verified.length;
    totalRecords += verified.length;
  }

  const attachments = (tables.ticket_attachments || []).map((att) => ({
    id: att.id,
    ticketId: att.ticketId,
    commentId: att.commentId ?? null,
    filename: att.filename,
    originalName: att.originalName,
    fileType: att.fileType,
    sizeBytes: att.sizeBytes,
    url: att.url,
  }));

  const manifest = {
    version: 2,
    createdAt: new Date().toISOString(),
    database: process.env.DB_NAME || 'tolii_workspace',
    tables: BACKUP_TABLES.map((t) => t.name),
    counts,
    totalRecords,
    attachments,
  };

  fs.writeFileSync(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify(manifest, null, 2),
    'utf8'
  );

  console.log('MySQL backup created and verified:', backupDir);
  console.log('Backup counts:', JSON.stringify(counts));
  console.log('Total records:', totalRecords, '| Attachments:', attachments.length);
}

backupMysql()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('MySQL backup failed:', err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
