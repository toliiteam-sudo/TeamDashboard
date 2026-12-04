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

async function backupMysql() {
  await sequelize.authenticate();

  const tables = {
    users: await User.findAll({ order: [['id', 'ASC']], raw: true }),
    tickets: await Ticket.findAll({ order: [['id', 'ASC']], raw: true }),
    ticket_assignees: await TicketAssignee.findAll({ order: [['id', 'ASC']], raw: true }),
    ticket_comments: await TicketComment.findAll({ order: [['id', 'ASC']], raw: true }),
    ticket_attachments: await TicketAttachment.findAll({ order: [['id', 'ASC']], raw: true }),
    ticket_activity_history: await TicketActivityHistory.findAll({ order: [['id', 'ASC']], raw: true }),
    releases: await Release.findAll({ order: [['id', 'ASC']], raw: true }),
    release_tickets: await ReleaseTicket.findAll({ order: [['id', 'ASC']], raw: true }),
    activities: await Activity.findAll({ order: [['id', 'ASC']], raw: true }),
    notifications: await Notification.findAll({ order: [['id', 'ASC']], raw: true }),
    workspace_settings: await WorkspaceSettings.findAll({ order: [['id', 'ASC']], raw: true }),
    ticket_counters: await TicketCounter.findAll({ raw: true }),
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
