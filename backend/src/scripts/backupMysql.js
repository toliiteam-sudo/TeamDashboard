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

async function fetchTableRows(model, tableName, orderById = true) {
  const tableDesc = await sequelize.getQueryInterface().describeTable(tableName);
  const existingColumns = new Set(Object.keys(tableDesc));
  const attributes = Object.entries(model.rawAttributes)
    .filter(([, attr]) => existingColumns.has(attr.field || attr.fieldName))
    .map(([name]) => name);

  return model.findAll({
    attributes,
    ...(orderById ? { order: [['id', 'ASC']] } : {}),
    raw: true,
  });
}

async function backupMysql() {
  await sequelize.authenticate();

  const tables = {
    users: await fetchTableRows(User, 'users'),
    tickets: await fetchTableRows(Ticket, 'tickets'),
    ticket_assignees: await fetchTableRows(TicketAssignee, 'ticket_assignees'),
    ticket_comments: await fetchTableRows(TicketComment, 'ticket_comments'),
    ticket_attachments: await fetchTableRows(TicketAttachment, 'ticket_attachments'),
    ticket_activity_history: await fetchTableRows(TicketActivityHistory, 'ticket_activity_history'),
    releases: await fetchTableRows(Release, 'releases'),
    release_tickets: await fetchTableRows(ReleaseTicket, 'release_tickets'),
    activities: await fetchTableRows(Activity, 'activities'),
    notifications: await fetchTableRows(Notification, 'notifications'),
    workspace_settings: await fetchTableRows(WorkspaceSettings, 'workspace_settings'),
    ticket_counters: await fetchTableRows(TicketCounter, 'ticket_counters', false),
  };

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(__dirname, '..', '..', 'backups', `mysql-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const counts = {};
  for (const [name, rows] of Object.entries(tables)) {
    const filePath = path.join(backupDir, `${name}.json`);
    fs.writeFileSync(filePath, JSON.stringify(rows, null, 2), 'utf8');
    const verified = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(verified) || verified.length !== rows.length) {
      throw new Error(`MySQL backup verification failed for ${name}.json`);
    }
    counts[name] = verified.length;
  }

  fs.writeFileSync(
    path.join(backupDir, 'manifest.json'),
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        database: process.env.DB_NAME || 'tolii_workspace',
        counts,
      },
      null,
      2
    ),
    'utf8'
  );

  console.log('MySQL backup created and verified:', backupDir);
  console.log('Backup counts:', JSON.stringify(counts));
}

backupMysql()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('MySQL backup failed:', err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
