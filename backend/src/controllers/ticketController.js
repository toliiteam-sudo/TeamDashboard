const { Op } = require('sequelize');
const {
  sequelize,
  Ticket,
  TicketCounter,
  TicketAssignee,
  TicketComment,
  TicketAttachment,
  TicketActivityHistory,
  User,
  Activity,
  Notification,
} = require('../models/sql');
const { serializeTicket } = require('../utils/sqlSerializers');
const { hasRole } = require('../utils/rolePermissions');
const { sanitizeTicketHtml, hasVisibleText } = require('../utils/sanitizeHtml');
const { persistUploadedFiles, deleteStoredFiles } = require('../services/objectStorage');
const {
  formatTimeLabel,
  getWorkspacePreferences,
  notifyUsers,
} = require('../utils/notificationHelper');

const formatHistoryTime = (date) => formatTimeLabel(date);

const TICKET_INCLUDE_LIST = [
  { model: User, as: 'reporter' },
  {
    model: TicketAssignee,
    as: 'assigneeLinks',
    include: [{ model: User, as: 'user' }],
  },
  { model: TicketAttachment, as: 'attachments' },
];

const TICKET_INCLUDE_DETAIL = [
  { model: User, as: 'reporter' },
  {
    model: TicketAssignee,
    as: 'assigneeLinks',
    include: [{ model: User, as: 'user' }],
  },
  { model: TicketAttachment, as: 'attachments' },
  {
    model: TicketComment,
    as: 'comments',
    include: [
      { model: User, as: 'author' },
      { model: TicketAttachment, as: 'attachments' },
    ],
  },
  { model: TicketActivityHistory, as: 'activityHistory' },
];

const findTicketByParam = async (rawParam, include = TICKET_INCLUDE_DETAIL, transaction = null) => {
  const raw = String(rawParam || '').trim();
  if (!raw) return null;

  if (raw.toUpperCase().startsWith('TOLII-')) {
    return Ticket.findOne({
      where: { ticketId: raw.toUpperCase() },
      include,
      transaction,
    });
  }

  const numId = Number(raw);
  if (!Number.isInteger(numId) || numId <= 0) {
    return null;
  }

  return Ticket.findByPk(numId, { include, transaction });
};

const prependHistory = async (ticketId, text, displayTime, transaction) => {
  await TicketActivityHistory.increment('sortOrder', {
    by: 1,
    where: { ticketId },
    transaction,
  });
  await TicketActivityHistory.create(
    { ticketId, text, displayTime, sortOrder: 0 },
    { transaction }
  );
};

const getTickets = async (req, res, next) => {
  try {
    const {
      search,
      status,
      priority,
      type,
      assignee,
      reporter,
      module: moduleName,
      deadline,
      createdDate,
      sort = 'newest',
      page = 1,
      limit = 10,
      includeDrafts = 'false',
    } = req.query;

    const where = {};
    if (includeDrafts !== 'true') {
      where.status = { [Op.ne]: 'DRAFT' };
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      where[Op.or] = [
        { ticketId: { [Op.like]: term } },
        { title: { [Op.like]: term } },
        { module: { [Op.like]: term } },
        { description: { [Op.like]: term } },
      ];
    }

    if (status && status !== 'ALL') where.status = status;
    if (priority && priority !== 'ALL') where.priority = priority;
    if (type && type !== 'ALL') where.type = type;
    if (reporter && reporter !== 'ALL') {
      const repId = Number(reporter);
      if (Number.isInteger(repId) && repId > 0) where.reporterId = repId;
    }
    if (moduleName && moduleName !== 'ALL') where.module = moduleName;

    if (assignee && assignee !== 'ALL') {
      const assigneeId = Number(assignee);
      if (!Number.isInteger(assigneeId) || assigneeId <= 0) {
        return res.json({ tickets: [], total: 0, page: 1, limit: 10, totalPages: 1 });
      }
      const links = await TicketAssignee.findAll({
        where: { userId: assigneeId },
        attributes: ['ticketId'],
      });
      const matchedIds = links.map((l) => l.ticketId);
      if (matchedIds.length === 0) {
        return res.json({ tickets: [], total: 0, page: 1, limit: 10, totalPages: 1 });
      }
      where.id = { [Op.in]: matchedIds };
    }

    const now = new Date();
    now.setUTCHours(0, 0, 0, 0);
    if (deadline === 'overdue') {
      where.deadline = { [Op.lt]: now };
      if (!status || status === 'ALL') {
        where.status = { [Op.and]: [{ [Op.ne]: 'VERIFIED' }, { [Op.ne]: 'DRAFT' }] };
      }
    } else if (deadline === 'upcoming') {
      where.deadline = { [Op.gte]: now };
    } else if (deadline === 'none') {
      where.deadline = { [Op.is]: null };
    }

    if (createdDate === 'today') {
      const start = new Date(now);
      start.setUTCHours(0, 0, 0, 0);
      where.createdAt = { [Op.gte]: start };
    } else if (createdDate === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 86400000);
      where.createdAt = { [Op.gte]: weekAgo };
    }

    let order = [
      ['updatedAt', 'DESC'],
      ['sequenceNumber', 'DESC'],
    ];
    if (sort === 'oldest') order = [['sequenceNumber', 'ASC']];
    else if (sort === 'updated') order = [['updatedAt', 'DESC']];
    else if (sort === 'deadline') order = [['deadline', 'ASC']];
    else if (sort === 'priority')
      order = [
        ['priority', 'ASC'],
        ['sequenceNumber', 'DESC'],
      ];

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 10));
    const offset = (pageNum - 1) * limitNum;

    const total = await Ticket.count({ where });
    const rows = await Ticket.findAll({
      where,
      include: TICKET_INCLUDE_LIST,
      order,
      limit: limitNum,
      offset,
    });

    res.json({
      tickets: rows.map(serializeTicket),
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.max(1, Math.ceil(total / limitNum)),
    });
  } catch (err) {
    next(err);
  }
};

const getTicketById = async (req, res, next) => {
  try {
    const ticket = await findTicketByParam(req.params.id, TICKET_INCLUDE_DETAIL);
    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }
    res.json({ ticket: serializeTicket(ticket) });
  } catch (err) {
    next(err);
  }
};

const TRANSIENT_MYSQL_CODES = new Set([1205, 1213, 8028, 9007]);
const TRANSIENT_MYSQL_NAMES = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);

const isTransientLockError = (err) => {
  const parent = err?.parent || err?.original || err;
  const msg = String(parent?.sqlMessage || parent?.message || err?.message || '').toLowerCase();
  return (
    TRANSIENT_MYSQL_CODES.has(parent?.errno) ||
    TRANSIENT_MYSQL_NAMES.has(parent?.code) ||
    msg.includes('write conflict') ||
    msg.includes('try again later') ||
    msg.includes('deadlock')
  );
};

const runTransactionWithRetry = async (fn, maxAttempts = 5) => {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await sequelize.transaction(fn);
    } catch (err) {
      if (!isTransientLockError(err) || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 20 * attempt + Math.floor(Math.random() * 25);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
};

const createTicket = async (req, res, next) => {
  let uploadedFiles = [];
  try {
    const {
      title,
      description,
      type = 'Bug',
      priority = 'HIGH',
      module: moduleName = 'Booking',
      assignees = [],
      deadline = null,
      expectedBehaviour = '',
      actualBehaviour = '',
      stepsToReproduce = '',
      device = '',
      operatingSystem = '',
      appVersion = '',
      isDraft = false,
      attachmentsMeta = [],
    } = req.body;

    const sanitizedDescription = sanitizeTicketHtml(description);

    if (!title || !title.trim() || !hasVisibleText(sanitizedDescription)) {
      return res
        .status(400)
        .json({ message: 'Ticket title and detailed description are required.' });
    }

    uploadedFiles = await persistUploadedFiles(req.files);

    let parsedMeta = [];
    if (typeof attachmentsMeta === 'string') {
      try {
        parsedMeta = JSON.parse(attachmentsMeta);
      } catch {
        parsedMeta = [];
      }
    } else if (Array.isArray(attachmentsMeta)) {
      parsedMeta = attachmentsMeta;
    }

    const rawAssignees =
      typeof assignees === 'string'
        ? assignees.split(',').filter(Boolean)
        : Array.isArray(assignees)
        ? assignees.filter(Boolean)
        : [];
    const parsedAssignees = [
      ...new Set(
        rawAssignees
          .map((id) => Number(id))
          .filter((id) => Number.isInteger(id) && id > 0)
      ),
    ];

    const draftFlag = isDraft === true || isDraft === 'true';
    const now = new Date();

    const createdTicketId = await runTransactionWithRetry(async (t) => {
      let counterRow = await TicketCounter.findByPk('tickets', {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });

      if (!counterRow) {
        await sequelize.query(
          `INSERT IGNORE INTO ticket_counters (counter_key, last_sequence)
           SELECT 'tickets', COALESCE(MAX(sequence_number), 0) FROM tickets`,
          { transaction: t }
        );
        counterRow = await TicketCounter.findByPk('tickets', {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
      }

      const seq = Number(counterRow.lastSequence) + 1;
      await counterRow.update({ lastSequence: seq }, { transaction: t });
      const ticketCode = `TOLII-${String(seq).padStart(3, '0')}`;

      const ticket = await Ticket.create(
        {
          ticketId: ticketCode,
          sequenceNumber: seq,
          title: title.trim(),
          description: sanitizedDescription,
          type,
          priority: String(priority).toUpperCase(),
          status: draftFlag ? 'DRAFT' : 'TODO',
          module: moduleName,
          reporterId: req.user.id,
          deadline: deadline ? new Date(deadline) : null,
          expectedBehaviour,
          actualBehaviour,
          stepsToReproduce,
          device,
          operatingSystem,
          appVersion,
          replyCount: 0,
          isDraft: draftFlag,
        },
        { transaction: t }
      );

      for (let i = 0; i < parsedAssignees.length; i += 1) {
        await TicketAssignee.create(
          { ticketId: ticket.id, userId: parsedAssignees[i], position: i },
          { transaction: t }
        );
      }

      const attachmentsToCreate =
        uploadedFiles.length > 0 ? uploadedFiles : parsedMeta;
      for (const att of attachmentsToCreate) {
        await TicketAttachment.create(
          {
            ticketId: ticket.id,
            commentId: null,
            filename: att.filename,
            originalName: att.originalName,
            fileType: att.fileType || 'FILE',
            sizeBytes: att.sizeBytes || 0,
            durationLabel: att.durationLabel || '',
            previewLabel: att.previewLabel || '',
            url: att.url,
          },
          { transaction: t }
        );
      }

      await TicketActivityHistory.create(
        {
          ticketId: ticket.id,
          text: `${req.user.name} created ticket`,
          displayTime: formatHistoryTime(now),
          sortOrder: 0,
        },
        { transaction: t }
      );

      if (!draftFlag) {
        await Activity.create(
          {
            actorId: req.user.id,
            action: 'created',
            ticketRefId: ticket.id,
            ticketCode: ticket.ticketId,
            description: `${req.user.name} created ${ticket.ticketId}`,
            displayTime: formatTimeLabel(now),
          },
          { transaction: t }
        );

        const prefs = await getWorkspacePreferences(t);
        if (prefs.prefAssignment) {
          await notifyUsers({
            userIds: parsedAssignees,
            excludeUserId: req.user.id,
            category: 'Assignment',
            title: `${req.user.name} assigned a ticket to you.`,
            message: `${req.user.name} assigned a ticket to you.`,
            subLabel: `${ticket.ticketId} · ${ticket.module}`,
            ticketCode: ticket.ticketId,
            actionUrl: `/tickets/${ticket.ticketId}`,
            displayTime: formatTimeLabel(now),
            transaction: t,
          });
        }
      }

      return ticket.id;
    });

    const populated = await Ticket.findByPk(createdTicketId, {
      include: TICKET_INCLUDE_DETAIL,
    });
    res.status(201).json({ ticket: serializeTicket(populated) });
  } catch (err) {
    await deleteStoredFiles(uploadedFiles).catch(() => {});
    next(err);
  }
};

const assertStatusTransitionAllowed = async ({ ticket, nextStatus, reqUser, transaction }) => {
  const previousStatus = ticket.status;
  if (!nextStatus || nextStatus === previousStatus) return;

  if (nextStatus === 'VERIFIED' && !hasRole(reqUser, 'Tester')) {
    const err = new Error('Verification restricted. Only authorized testers can verify a ticket.');
    err.statusCode = 403;
    throw err;
  }

  if (nextStatus === 'DONE' || nextStatus === 'IN PROGRESS' || nextStatus === 'TODO') {
    const assigneeRows = await TicketAssignee.findAll({
      where: { ticketId: ticket.id },
      attributes: ['userId'],
      transaction,
    });
    const isAssigned = assigneeRows.some((a) => Number(a.userId) === Number(reqUser.id));
    const isQaReturn =
      nextStatus === 'IN PROGRESS' &&
      (previousStatus === 'DONE' || previousStatus === 'VERIFIED') &&
      hasRole(reqUser, 'Tester');
    const isDraftPublishByReporter =
      previousStatus === 'DRAFT' &&
      nextStatus === 'TODO' &&
      Number(ticket.reporterId) === Number(reqUser.id);

    if (!isAssigned && !isQaReturn && !isDraftPublishByReporter) {
      const err = new Error(
        nextStatus === 'DONE'
          ? 'Only assigned team members can complete this task.'
          : nextStatus === 'TODO'
          ? 'Only assigned team members can stop or move this task.'
          : 'Only assigned team members can start this task.'
      );
      err.statusCode = 403;
      throw err;
    }
  }
};

const updateTicketStatus = async (req, res, next) => {
  try {
    const { status } = req.body;
    const allowed = ['TODO', 'IN PROGRESS', 'DONE', 'VERIFIED'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: 'Invalid workflow status.' });
    }

    if (status === 'VERIFIED' && !hasRole(req.user, 'Tester')) {
      return res.status(403).json({
        message: 'Verification restricted. Only authorized testers can verify a ticket.',
      });
    }

    const updatedId = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const previousStatus = ticket.status;
      if (status === 'VERIFIED' && previousStatus !== 'DONE' && previousStatus !== 'VERIFIED') {
        const err = new Error(
          'Ticket must be submitted and completed (DONE) before QA verification.'
        );
        err.statusCode = 400;
        throw err;
      }

      if (previousStatus === status) {
        return ticket.id;
      }

      await assertStatusTransitionAllowed({
        ticket,
        nextStatus: status,
        reqUser: req.user,
        transaction: t,
      });

      await ticket.update({ status, isDraft: false }, { transaction: t });

      const now = new Date();
      const historyLabel =
        status === 'VERIFIED'
          ? `${req.user.name} verified ticket`
          : status === 'DONE'
          ? `${req.user.name} submitted & completed ticket`
          : (previousStatus === 'DONE' || previousStatus === 'VERIFIED') &&
            status === 'IN PROGRESS'
          ? `${req.user.name} returned to IN PROGRESS`
          : `${req.user.name} moved to ${status}`;

      await prependHistory(ticket.id, historyLabel, formatHistoryTime(now), t);

      const activityAction =
        status === 'VERIFIED'
          ? 'verified'
          : status === 'DONE'
          ? 'completed'
          : 'moved';

      const activityDescription =
        status === 'VERIFIED'
          ? `${req.user.name} verified ${ticket.ticketId}`
          : status === 'DONE'
          ? `${req.user.name} completed ${ticket.ticketId}`
          : `${req.user.name} moved ${ticket.ticketId} to ${status}`;

      await Activity.create(
        {
          actorId: req.user.id,
          action: activityAction,
          ticketRefId: ticket.id,
          ticketCode: ticket.ticketId,
          description: activityDescription,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      if (status === 'DONE') {
        const activeUsers = await User.findAll({
          where: { isActive: true },
          transaction: t,
        });
        const testers = activeUsers.filter((u) => hasRole(u, 'Tester'));
        await notifyUsers({
          userIds: testers.map((tester) => tester.id),
          excludeUserId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} completed ${ticket.ticketId} for QA verification.`,
          message: `${req.user.name} marked ${ticket.ticketId} as DONE.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else if (
        (previousStatus === 'DONE' || previousStatus === 'VERIFIED') &&
        status === 'IN PROGRESS'
      ) {
        const assigneeRows = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          attributes: ['userId'],
          transaction: t,
        });
        await notifyUsers({
          userIds: [ticket.reporterId, ...assigneeRows.map((a) => a.userId)],
          excludeUserId: req.user.id,
          category: 'QA verification failed',
          title: `${req.user.name} returned ${ticket.ticketId} to development.`,
          message: `${req.user.name} moved ${ticket.ticketId} back to IN PROGRESS.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else if (status === 'VERIFIED') {
        const assigneeRows = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          attributes: ['userId'],
          transaction: t,
        });
        await notifyUsers({
          userIds: [ticket.reporterId, ...assigneeRows.map((a) => a.userId)],
          excludeUserId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} verified ${ticket.ticketId}.`,
          message: `${req.user.name} marked ${ticket.ticketId} as VERIFIED.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return ticket.id;
    });

    const populated = await Ticket.findByPk(updatedId, {
      include: TICKET_INCLUDE_DETAIL,
    });
    res.json({ ticket: serializeTicket(populated) });
  } catch (err) {
    next(err);
  }
};

const updateTicket = async (req, res, next) => {
  try {
    if (req.body.status === 'VERIFIED' && !hasRole(req.user, 'Tester')) {
      return res.status(403).json({
        message: 'Verification restricted. Only authorized testers can verify a ticket.',
      });
    }

    const updatedId = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      if (
        req.body.status === 'VERIFIED' &&
        ticket.status !== 'DONE' &&
        ticket.status !== 'VERIFIED'
      ) {
        const err = new Error(
          'Ticket must be submitted and completed (DONE) before QA verification.'
        );
        err.statusCode = 400;
        throw err;
      }

      if (req.body.status !== undefined) {
        await assertStatusTransitionAllowed({
          ticket,
          nextStatus: req.body.status,
          reqUser: req.user,
          transaction: t,
        });
      }

      const updatable = [
        'title',
        'description',
        'type',
        'priority',
        'status',
        'module',
        'deadline',
        'expectedBehaviour',
        'actualBehaviour',
        'stepsToReproduce',
        'device',
        'operatingSystem',
        'appVersion',
      ];

      const updates = {};
      updatable.forEach((field) => {
        if (req.body[field] !== undefined) {
          if (field === 'deadline') {
            updates.deadline = req.body.deadline ? new Date(req.body.deadline) : null;
          } else if (field === 'description') {
            const sanitizedDescription = sanitizeTicketHtml(req.body.description);
            if (!hasVisibleText(sanitizedDescription)) {
              const err = new Error('Ticket description cannot be empty.');
              err.statusCode = 400;
              throw err;
            }
            updates.description = sanitizedDescription;
          } else {
            updates[field] = req.body[field];
          }
        }
      });

      if (Object.keys(updates).length > 0) {
        await ticket.update(updates, { transaction: t });
      }

      if (req.body.assignees !== undefined) {
        const raw = Array.isArray(req.body.assignees) ? req.body.assignees : [];
        const assigneeIds = [
          ...new Set(
            raw.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
          ),
        ];
        const previousAssignees = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          attributes: ['userId'],
          transaction: t,
        });
        const prevSet = new Set(previousAssignees.map((a) => Number(a.userId)));
        const addedIds = assigneeIds.filter((id) => !prevSet.has(id));

        await TicketAssignee.destroy({ where: { ticketId: ticket.id }, transaction: t });
        for (let i = 0; i < assigneeIds.length; i += 1) {
          await TicketAssignee.create(
            { ticketId: ticket.id, userId: assigneeIds[i], position: i },
            { transaction: t }
          );
        }

        if (addedIds.length > 0 && !ticket.isDraft) {
          const prefs = await getWorkspacePreferences(t);
          if (prefs.prefAssignment) {
            await notifyUsers({
              userIds: addedIds,
              excludeUserId: req.user.id,
              category: 'Assignment',
              title: `${req.user.name} assigned ${ticket.ticketId} to you.`,
              message: `${req.user.name} assigned ${ticket.ticketId} to you.`,
              subLabel: `${ticket.ticketId} · ${ticket.module}`,
              ticketCode: ticket.ticketId,
              actionUrl: `/tickets/${ticket.ticketId}`,
              displayTime: formatTimeLabel(new Date()),
              transaction: t,
            });
          }
        }
      }

      await prependHistory(
        ticket.id,
        `${req.user.name} updated ticket`,
        formatHistoryTime(new Date()),
        t
      );

      return ticket.id;
    });

    const populated = await Ticket.findByPk(updatedId, {
      include: TICKET_INCLUDE_DETAIL,
    });
    res.json({ ticket: serializeTicket(populated) });
  } catch (err) {
    next(err);
  }
};

const addComment = async (req, res, next) => {
  let uploadedFiles = [];
  try {
    const { text } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ message: 'Comment text is required.' });
    }

    const now = new Date();
    uploadedFiles = await persistUploadedFiles(req.files);

    const ticketId = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const comment = await TicketComment.create(
        {
          ticketId: ticket.id,
          authorId: req.user.id,
          text: text.trim(),
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      for (const att of uploadedFiles) {
        await TicketAttachment.create(
          {
            ticketId: ticket.id,
            commentId: comment.id,
            filename: att.filename,
            originalName: att.originalName,
            fileType: att.fileType,
            sizeBytes: att.sizeBytes,
            url: att.url,
          },
          { transaction: t }
        );
      }

      const totalComments = await TicketComment.count({
        where: { ticketId: ticket.id },
        transaction: t,
      });
      await ticket.update({ replyCount: totalComments }, { transaction: t });

      await Activity.create(
        {
          actorId: req.user.id,
          action: 'commented',
          ticketRefId: ticket.id,
          ticketCode: ticket.ticketId,
          description: `${req.user.name} commented on ${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      const prefs = await getWorkspacePreferences(t);
      if (prefs.prefComment) {
        const assigneeRows = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          attributes: ['userId'],
          transaction: t,
        });
        await notifyUsers({
          userIds: [ticket.reporterId, ...assigneeRows.map((a) => a.userId)],
          excludeUserId: req.user.id,
          category: 'Comment',
          title: `${req.user.name} commented on ${ticket.ticketId}.`,
          message: text.trim().slice(0, 160),
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return ticket.id;
    });

    const populated = await Ticket.findByPk(ticketId, {
      include: TICKET_INCLUDE_DETAIL,
    });
    res.status(201).json({ ticket: serializeTicket(populated) });
  } catch (err) {
    await deleteStoredFiles(uploadedFiles).catch(() => {});
    next(err);
  }
};

const addAttachments = async (req, res, next) => {
  let uploadedFiles = [];
  try {
    const files = req.files || [];
    if (files.length === 0) {
      return res.status(400).json({ message: 'Please select at least one file to upload.' });
    }

    const now = new Date();
    uploadedFiles = await persistUploadedFiles(files);

    const ticketId = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      for (const att of uploadedFiles) {
        await TicketAttachment.create(
          {
            ticketId: ticket.id,
            commentId: null,
            filename: att.filename,
            originalName: att.originalName,
            fileType: att.fileType,
            sizeBytes: att.sizeBytes,
            url: att.url,
          },
          { transaction: t }
        );
      }

      const fileCount = uploadedFiles.length;
      await prependHistory(
        ticket.id,
        `${req.user.name} uploaded ${fileCount} attachment${fileCount > 1 ? 's' : ''}`,
        formatHistoryTime(now),
        t
      );

      await Activity.create(
        {
          actorId: req.user.id,
          action: 'updated',
          ticketRefId: ticket.id,
          ticketCode: ticket.ticketId,
          description: `${req.user.name} attached ${fileCount} file${fileCount > 1 ? 's' : ''} to ${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      return ticket.id;
    });

    const populated = await Ticket.findByPk(ticketId, {
      include: TICKET_INCLUDE_DETAIL,
    });
    res.status(201).json({ ticket: serializeTicket(populated) });
  } catch (err) {
    await deleteStoredFiles(uploadedFiles).catch(() => {});
    next(err);
  }
};

const deleteTicket = async (req, res, next) => {
  try {
    const ticket = await findTicketByParam(req.params.id, [
      { model: TicketAttachment, as: 'attachments' },
    ]);
    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }
    const code = ticket.ticketId;
    const storedFiles = (ticket.attachments || []).map((a) => ({ filename: a.filename }));
    await ticket.destroy();
    await deleteStoredFiles(storedFiles).catch(() => {});
    res.json({ message: `${code} deleted.` });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getTickets,
  getTicketById,
  createTicket,
  updateTicketStatus,
  updateTicket,
  addComment,
  addAttachments,
  deleteTicket,
};
