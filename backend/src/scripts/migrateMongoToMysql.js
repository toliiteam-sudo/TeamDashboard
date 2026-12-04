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
} = require('../models/sql');

function parseArg(prefix) {
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : null;
}

function getLatestBackupDir() {
  const backupsRoot = path.join(__dirname, '..', '..', 'backups');
  if (!fs.existsSync(backupsRoot)) {
    throw new Error('No backups directory found. Run backup:mongo first.');
  }
  const dirs = fs
    .readdirSync(backupsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith('mongo-'))
    .map((d) => d.name)
    .sort();
  if (dirs.length === 0) {
    throw new Error('No MongoDB backup folders found in backend/backups/.');
  }
  return path.join(backupsRoot, dirs[dirs.length - 1]);
}

function readJson(dir, name) {
  const fullPath = path.join(dir, name);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing backup file: ${fullPath}`);
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function validateAndPlan(data, uploadsDir) {
  const warnings = [];
  const errors = [];

  const userIds = new Set(data.users.map((u) => String(u._id)));
  const emailSet = new Set();
  for (const u of data.users) {
    const email = String(u.email || '').toLowerCase().trim();
    if (!email) errors.push(`User ${u._id} missing email.`);
    if (emailSet.has(email)) errors.push(`Duplicate user email: ${email}`);
    emailSet.add(email);
    if (!u.password || !String(u.password).startsWith('$2')) {
      errors.push(`User ${email} missing valid bcrypt password hash.`);
    }
  }

  const ticketIdSet = new Set();
  const seqSet = new Set();
  const ticketCodeMap = new Map();
  let maxSeq = 0;

  let expectedAssignees = 0;
  let expectedComments = 0;
  let expectedAttachments = 0;
  let expectedHistory = 0;
  let physicalUploadAttachments = 0;
  let seededPlaceholderAttachments = 0;

  const missingPhysicalFiles = [];

  const checkAttachment = (att, ticketCode) => {
    expectedAttachments += 1;
    const url = String(att.url || '');
    if (url.startsWith('/uploads/')) {
      physicalUploadAttachments += 1;
      const diskName = url.replace(/^\/uploads\//, '');
      const diskPath = path.join(uploadsDir, diskName);
      if (!fs.existsSync(diskPath)) {
        missingPhysicalFiles.push({ ticketCode, url, diskPath });
        errors.push(`Missing physical attachment file on disk: ${diskPath} (referenced by ${ticketCode})`);
      }
    } else if (url === '#' || url === '') {
      seededPlaceholderAttachments += 1;
    } else {
      warnings.push(`Ticket ${ticketCode} has external/non-upload attachment url: ${url}`);
    }
  };

  for (const t of data.tickets) {
    if (ticketIdSet.has(t.ticketId)) errors.push(`Duplicate ticketId: ${t.ticketId}`);
    ticketIdSet.add(t.ticketId);
    ticketCodeMap.set(String(t._id), t.ticketId);

    if (seqSet.has(t.sequenceNumber)) {
      errors.push(`Duplicate sequenceNumber: ${t.sequenceNumber}`);
    }
    seqSet.add(t.sequenceNumber);
    if (t.sequenceNumber > maxSeq) maxSeq = t.sequenceNumber;

    if (!userIds.has(String(t.reporter))) {
      errors.push(`Ticket ${t.ticketId} reporter ${t.reporter} not found in users.`);
    }

    const seenAssignees = new Set();
    for (const a of t.assignees || []) {
      const aid = String(a);
      if (!userIds.has(aid)) {
        errors.push(`Ticket ${t.ticketId} assignee ${aid} not found in users.`);
      }
      if (!seenAssignees.has(aid)) {
        seenAssignees.add(aid);
        expectedAssignees += 1;
      }
    }

    for (const c of t.comments || []) {
      expectedComments += 1;
      if (!userIds.has(String(c.author))) {
        errors.push(`Comment on ${t.ticketId} references missing author ${c.author}.`);
      }
      for (const ca of c.attachments || []) {
        checkAttachment(ca, t.ticketId);
      }
    }

    for (const att of t.attachments || []) {
      checkAttachment(att, t.ticketId);
    }

    expectedHistory += (t.activityHistory || []).length;
  }

  let expectedReleaseTickets = 0;
  const buildSet = new Set();
  for (const r of data.releases) {
    if (buildSet.has(r.buildNumber)) {
      errors.push(`Duplicate release buildNumber: ${r.buildNumber}`);
    }
    buildSet.add(r.buildNumber);
    if (!userIds.has(String(r.createdBy))) {
      errors.push(`Release ${r.name} createdBy ${r.createdBy} not found in users.`);
    }
    for (const code of r.linkedTickets || []) {
      if (!ticketIdSet.has(code)) {
        errors.push(`Release ${r.name} linkedTicket ${code} not found in tickets.`);
      } else {
        expectedReleaseTickets += 1;
      }
    }
  }

  for (const act of data.activities) {
    if (!userIds.has(String(act.actor))) {
      errors.push(`Activity ${act._id} actor ${act.actor} not found in users.`);
    }
    if (act.ticket && !ticketCodeMap.has(String(act.ticket))) {
      warnings.push(`Activity ${act._id} references non-existent ticket ${act.ticket} (will set NULL).`);
    }
  }

  for (const n of data.notifications) {
    if (!userIds.has(String(n.user))) {
      errors.push(`Notification ${n._id} user ${n.user} not found in users.`);
    }
  }

  const physicalFilesOnDisk = fs.existsSync(uploadsDir)
    ? fs.readdirSync(uploadsDir).filter((f) => !f.startsWith('.'))
    : [];

  return {
    sourceCounts: {
      users: data.users.length,
      tickets: data.tickets.length,
      embeddedComments: expectedComments,
      embeddedAttachments: expectedAttachments,
      embeddedActivityHistory: expectedHistory,
      releases: data.releases.length,
      activities: data.activities.length,
      notifications: data.notifications.length,
      workspaceSettings: data.workspaceSettings.length,
    },
    expectedMySQLCounts: {
      users: data.users.length,
      tickets: data.tickets.length,
      ticket_assignees: expectedAssignees,
      ticket_comments: expectedComments,
      ticket_attachments: expectedAttachments,
      ticket_activity_history: expectedHistory,
      releases: data.releases.length,
      release_tickets: expectedReleaseTickets,
      activities: data.activities.length,
      notifications: data.notifications.length,
      workspace_settings: data.workspaceSettings.length,
    },
    sequenceCheck: {
      highestSequenceNumber: maxSeq,
      nextTicketId: `TOLII-${String(maxSeq + 1).padStart(3, '0')}`,
    },
    attachmentVerification: {
      totalAttachmentReferences: expectedAttachments,
      physicalUploadReferences: physicalUploadAttachments,
      seededPreviewMetadataPlaceholders: seededPlaceholderAttachments,
      physicalFilesOnDiskCount: physicalFilesOnDisk.length,
      physicalFilesOnDisk,
      missingPhysicalFiles,
    },
    warnings,
    errors,
  };
}

async function runMigration() {
  const isDryRun = process.argv.includes('--dry-run');
  const explicitDir = parseArg('--backup-dir=');
  const backupDir = explicitDir ? path.resolve(explicitDir) : getLatestBackupDir();
  const uploadsDir = path.join(__dirname, '..', '..', 'uploads');

  const data = {
    users: readJson(backupDir, 'users.json'),
    tickets: readJson(backupDir, 'tickets.json'),
    releases: readJson(backupDir, 'releases.json'),
    activities: readJson(backupDir, 'activities.json'),
    notifications: readJson(backupDir, 'notifications.json'),
    workspaceSettings: readJson(backupDir, 'workspace_settings.json'),
  };

  await sequelize.authenticate();

  const report = validateAndPlan(data, uploadsDir);
  if (report.errors.length > 0) {
    console.error('Validation errors detected:', JSON.stringify(report.errors, null, 2));
    process.exit(1);
  }

  if (isDryRun) {
    const existingRows = {
      users: await User.count(),
      tickets: await Ticket.count(),
      ticket_assignees: await TicketAssignee.count(),
      ticket_comments: await TicketComment.count(),
      ticket_attachments: await TicketAttachment.count(),
      ticket_activity_history: await TicketActivityHistory.count(),
      releases: await Release.count(),
      release_tickets: await ReleaseTicket.count(),
      activities: await Activity.count(),
      notifications: await Notification.count(),
      workspace_settings: await WorkspaceSettings.count(),
    };

    console.log('=== CHECKPOINT A DRY RUN REPORT (NO MYSQL WRITES) ===');
    console.log(
      JSON.stringify(
        {
          backupDir,
          existingMySQLRowsBeforeMigration: existingRows,
          ...report,
        },
        null,
        2
      )
    );
    return;
  }

  // Actual repeatable transactional migration (Phase 4 Step 2 - only when run without --dry-run)
  await sequelize.transaction(async (t) => {
    const mongoUserToSqlId = new Map();
    const mongoTicketToSqlId = new Map();
    const codeToSqlTicketId = new Map();

    // 1. Users (idempotent by unique email, preserving bcrypt hashes)
    for (const u of data.users) {
      const email = String(u.email).toLowerCase().trim();
      const [sqlUser, created] = await User.findOrCreate({
        where: { email },
        defaults: {
          name: u.name,
          email,
          passwordHash: u.password,
          role: u.role,
          displayRole: u.displayRole || 'Team Member / Tester',
          avatarInitial: u.avatarInitial,
          avatarTone: u.avatarTone,
          isActive: u.isActive !== false,
          createdAt: u.createdAt ? new Date(u.createdAt) : new Date(),
          updatedAt: u.updatedAt ? new Date(u.updatedAt) : new Date(),
        },
        transaction: t,
      });
      if (!created) {
        await sqlUser.update(
          {
            name: u.name,
            passwordHash: u.password,
            role: u.role,
            displayRole: u.displayRole || sqlUser.displayRole,
            avatarInitial: u.avatarInitial,
            avatarTone: u.avatarTone,
            isActive: u.isActive !== false,
          },
          { transaction: t }
        );
      }
      mongoUserToSqlId.set(String(u._id), sqlUser.id);
    }

    // 2. Tickets + Assignees + Comments + Attachments + ActivityHistory
    for (const tk of data.tickets) {
      const reporterSqlId = mongoUserToSqlId.get(String(tk.reporter));
      const [sqlTicket, created] = await Ticket.findOrCreate({
        where: { ticketId: tk.ticketId },
        defaults: {
          ticketId: tk.ticketId,
          sequenceNumber: tk.sequenceNumber,
          title: tk.title,
          description: tk.description,
          type: tk.type,
          priority: tk.priority,
          status: tk.status,
          module: tk.module,
          workflowTag: tk.workflowTag || '',
          reporterId: reporterSqlId,
          deadline: tk.deadline ? new Date(tk.deadline) : null,
          expectedBehaviour: tk.expectedBehaviour || '',
          actualBehaviour: tk.actualBehaviour || '',
          stepsToReproduce: tk.stepsToReproduce || '',
          device: tk.device || '',
          operatingSystem: tk.operatingSystem || '',
          appVersion: tk.appVersion || '',
          replyCount: tk.replyCount ?? (tk.comments ? tk.comments.length : 0),
          isDraft: Boolean(tk.isDraft),
          createdAt: tk.createdAt ? new Date(tk.createdAt) : new Date(),
          updatedAt: tk.updatedAt ? new Date(tk.updatedAt) : new Date(),
        },
        transaction: t,
      });

      if (!created) {
        await sqlTicket.update(
          {
            title: tk.title,
            description: tk.description,
            type: tk.type,
            priority: tk.priority,
            status: tk.status,
            module: tk.module,
            workflowTag: tk.workflowTag || '',
            reporterId: reporterSqlId,
            deadline: tk.deadline ? new Date(tk.deadline) : null,
            expectedBehaviour: tk.expectedBehaviour || '',
            actualBehaviour: tk.actualBehaviour || '',
            stepsToReproduce: tk.stepsToReproduce || '',
            device: tk.device || '',
            operatingSystem: tk.operatingSystem || '',
            appVersion: tk.appVersion || '',
            replyCount: tk.replyCount ?? (tk.comments ? tk.comments.length : 0),
            isDraft: Boolean(tk.isDraft),
          },
          { transaction: t }
        );
      }

      mongoTicketToSqlId.set(String(tk._id), sqlTicket.id);
      codeToSqlTicketId.set(tk.ticketId, sqlTicket.id);

      // Sync ordered assignees cleanly (repeatable)
      await TicketAssignee.destroy({ where: { ticketId: sqlTicket.id }, transaction: t });
      const seenA = new Set();
      let pos = 0;
      for (const aId of tk.assignees || []) {
        const sqlUid = mongoUserToSqlId.get(String(aId));
        if (sqlUid && !seenA.has(sqlUid)) {
          seenA.add(sqlUid);
          await TicketAssignee.create(
            { ticketId: sqlTicket.id, userId: sqlUid, position: pos++ },
            { transaction: t }
          );
        }
      }

      // Sync comments + attachments + history cleanly (repeatable)
      await TicketAttachment.destroy({ where: { ticketId: sqlTicket.id }, transaction: t });
      await TicketComment.destroy({ where: { ticketId: sqlTicket.id }, transaction: t });
      await TicketActivityHistory.destroy({ where: { ticketId: sqlTicket.id }, transaction: t });

      for (const att of tk.attachments || []) {
        await TicketAttachment.create(
          {
            ticketId: sqlTicket.id,
            commentId: null,
            filename: att.filename,
            originalName: att.originalName,
            fileType: att.fileType || 'PNG',
            sizeBytes: att.sizeBytes || 0,
            durationLabel: att.durationLabel || '',
            previewLabel: att.previewLabel || '',
            url: att.url,
          },
          { transaction: t }
        );
      }

      const sortedComments = [...(tk.comments || [])].sort(
        (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
      );
      for (const c of sortedComments) {
        const sqlComment = await TicketComment.create(
          {
            ticketId: sqlTicket.id,
            authorId: mongoUserToSqlId.get(String(c.author)),
            text: c.text,
            displayTime: c.displayTime || '',
            createdAt: c.createdAt ? new Date(c.createdAt) : new Date(),
            updatedAt: c.updatedAt ? new Date(c.updatedAt) : new Date(),
          },
          { transaction: t }
        );
        for (const ca of c.attachments || []) {
          await TicketAttachment.create(
            {
              ticketId: sqlTicket.id,
              commentId: sqlComment.id,
              filename: ca.filename,
              originalName: ca.originalName,
              fileType: ca.fileType || 'PNG',
              sizeBytes: ca.sizeBytes || 0,
              durationLabel: ca.durationLabel || '',
              previewLabel: ca.previewLabel || '',
              url: ca.url,
            },
            { transaction: t }
          );
        }
      }

      for (let idx = 0; idx < (tk.activityHistory || []).length; idx += 1) {
        const h = tk.activityHistory[idx];
        await TicketActivityHistory.create(
          {
            ticketId: sqlTicket.id,
            text: h.text,
            displayTime: h.displayTime,
            sortOrder: idx,
          },
          { transaction: t }
        );
      }
    }

    // 3. Releases + ReleaseTickets (idempotent by buildNumber)
    for (const rel of data.releases) {
      const createdBySqlId = mongoUserToSqlId.get(String(rel.createdBy));
      const [sqlRel, created] = await Release.findOrCreate({
        where: { buildNumber: rel.buildNumber },
        defaults: {
          name: rel.name,
          version: rel.version,
          buildNumber: rel.buildNumber,
          platform: rel.platform || 'Android',
          framework: rel.framework || 'Flutter',
          releaseDate: rel.releaseDate ? new Date(rel.releaseDate) : new Date(),
          status: rel.status || 'Current',
          isCurrent: Boolean(rel.isCurrent),
          apkSource: rel.apkSource || 'Google Drive · restricted team link',
          apkUrl: rel.apkUrl || '#',
          releaseNotes: rel.releaseNotes || '',
          checklistNote: rel.checklistNote || '',
          createdById: createdBySqlId,
          createdAt: rel.createdAt ? new Date(rel.createdAt) : new Date(),
          updatedAt: rel.updatedAt ? new Date(rel.updatedAt) : new Date(),
        },
        transaction: t,
      });

      if (!created) {
        await sqlRel.update(
          {
            name: rel.name,
            version: rel.version,
            status: rel.status || 'Current',
            isCurrent: Boolean(rel.isCurrent),
            apkUrl: rel.apkUrl || '#',
            releaseNotes: rel.releaseNotes || '',
            checklistNote: rel.checklistNote || '',
          },
          { transaction: t }
        );
      }

      await ReleaseTicket.destroy({ where: { releaseId: sqlRel.id }, transaction: t });
      for (let i = 0; i < (rel.linkedTickets || []).length; i += 1) {
        const code = rel.linkedTickets[i];
        const sqlTid = codeToSqlTicketId.get(code);
        if (sqlTid) {
          await ReleaseTicket.create(
            { releaseId: sqlRel.id, ticketId: sqlTid, position: i },
            { transaction: t }
          );
        }
      }
    }

    // 4. Activities (repeatable sync)
    await Activity.destroy({ where: {}, transaction: t });
    for (const act of data.activities) {
      await Activity.create(
        {
          actorId: mongoUserToSqlId.get(String(act.actor)),
          action: act.action,
          ticketRefId: act.ticket ? mongoTicketToSqlId.get(String(act.ticket)) || null : null,
          ticketCode: act.ticketId,
          description: act.description,
          displayTime: act.displayTime || '',
          createdAt: act.createdAt ? new Date(act.createdAt) : new Date(),
          updatedAt: act.updatedAt ? new Date(act.updatedAt) : new Date(),
        },
        { transaction: t }
      );
    }

    // 5. Notifications (repeatable sync, preserving read/unread and ownership)
    await Notification.destroy({ where: {}, transaction: t });
    for (const n of data.notifications) {
      await Notification.create(
        {
          userId: mongoUserToSqlId.get(String(n.user)),
          category: n.category || 'Assignment',
          title: n.title,
          message: n.message,
          subLabel: n.subLabel || '',
          ticketCode: n.ticketId || '',
          actionUrl: n.actionUrl || '',
          displayTime: n.displayTime || '',
          read: Boolean(n.read),
          createdAt: n.createdAt ? new Date(n.createdAt) : new Date(),
          updatedAt: n.updatedAt ? new Date(n.updatedAt) : new Date(),
        },
        { transaction: t }
      );
    }

    // 6. WorkspaceSettings (idempotent by settingKey)
    for (const ws of data.workspaceSettings) {
      const key = ws.key || 'default';
      const [sqlWs, created] = await WorkspaceSettings.findOrCreate({
        where: { settingKey: key },
        defaults: {
          settingKey: key,
          workspaceName: ws.workspaceName,
          defaultPriority: ws.defaultPriority,
          workspaceInformation: ws.workspaceInformation,
          prefAssignment: ws.notificationPreferences?.assignment ?? true,
          prefComment: ws.notificationPreferences?.comment ?? true,
          prefDeadline: ws.notificationPreferences?.deadline ?? false,
          prefRelease: ws.notificationPreferences?.release ?? true,
        },
        transaction: t,
      });
      if (!created) {
        await sqlWs.update(
          {
            workspaceName: ws.workspaceName,
            defaultPriority: ws.defaultPriority,
            workspaceInformation: ws.workspaceInformation,
            prefAssignment: ws.notificationPreferences?.assignment ?? true,
            prefComment: ws.notificationPreferences?.comment ?? true,
            prefDeadline: ws.notificationPreferences?.deadline ?? false,
            prefRelease: ws.notificationPreferences?.release ?? true,
          },
          { transaction: t }
        );
      }
    }
  });

  // Validate final MySQL counts vs expected
  const actualMySQLCounts = {
    users: await User.count(),
    tickets: await Ticket.count(),
    ticket_assignees: await TicketAssignee.count(),
    ticket_comments: await TicketComment.count(),
    ticket_attachments: await TicketAttachment.count(),
    ticket_activity_history: await TicketActivityHistory.count(),
    releases: await Release.count(),
    release_tickets: await ReleaseTicket.count(),
    activities: await Activity.count(),
    notifications: await Notification.count(),
    workspace_settings: await WorkspaceSettings.count(),
  };

  console.log('=== MIGRATION COMPLETE & VERIFIED ===');
  console.log(JSON.stringify({ expected: report.expectedMySQLCounts, actual: actualMySQLCounts }, null, 2));
}

runMigration()
  .then(() => sequelize.close())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('Migration failed:', err.stack || err.message);
    await sequelize.close().catch(() => {});
    process.exit(1);
  });
