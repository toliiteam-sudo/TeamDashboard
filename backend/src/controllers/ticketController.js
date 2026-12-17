const { Op } = require('sequelize');
const {
  sequelize,
  Ticket,
  TicketCounter,
  TicketAssignee,
  TicketComment,
  TicketAttachment,
  TicketActivityHistory,
  TicketLink,
  User,
  ProjectMember,
  Activity,
  Notification,
} = require('../models/sql');
const { serializeTicket } = require('../utils/sqlSerializers');
const { isGlobalAdmin } = require('../utils/rolePermissions');
const { authorizeProjectForRecord } = require('../middleware/projectContext');
const { sanitizeTicketHtml, hasVisibleText } = require('../utils/sanitizeHtml');
const { persistUploadedFiles, deleteStoredFiles } = require('../services/objectStorage');
const {
  formatTimeLabel,
  getWorkspacePreferences,
  notifyUsers,
  notifyTeam,
  notifyTeamWithMentions,
} = require('../utils/notificationHelper');
const {
  computeTicketFieldDiffs,
  emitTicketCreatedEvent,
  emitTicketStatusEvent,
  emitTicketReassignedEvent,
  emitTicketUpdatedEvent,
  emitCommentAddedEvent,
  emitAttachmentsAddedEvent,
  emitTicketLinkEvent,
  emitTicketDeletedEvent,
} = require('../services/whatsappEventService');

const extractMentionedUserIds = (text, activeUsers = []) => {
  if (!text) return [];
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matched = [];
  for (const u of activeUsers) {
    const fullName = String(u.name || '').trim();
    const firstName = fullName.split(/\s+/)[0];
    const fullRe = fullName
      ? new RegExp(`(?:^|\\s)@${escapeRegExp(fullName)}(?=$|[\\s,;:!?)\\]}]|\\.(?=\\s|$))`, 'i')
      : null;
    const firstRe = firstName
      ? new RegExp(`(?:^|\\s)@${escapeRegExp(firstName)}(?=$|[\\s,;:!?)\\]}]|\\.(?=\\s|$))`, 'i')
      : null;
    if ((fullRe && fullRe.test(text)) || (firstRe && firstRe.test(text))) {
      matched.push(u.id);
    }
  }
  return matched;
};

const formatDateOnlyKey = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

const formatHistoryTime = (date) => formatTimeLabel(date);

const ALLOWED_TICKET_TYPES = new Set([
  'Bug',
  'Feature',
  'Suggestion',
  'Task',
  'QA',
  'Epic',
  'Story',
  'Subtask',
]);

const ALLOWED_LINK_TYPES = new Set([
  'relates_to',
  'blocks',
  'is_blocked_by',
  'duplicates',
]);

const TICKET_CODE_REGEX = /^[A-Z0-9]{2,16}-\d+$/i;

const getAuthorizedProjectUsers = async (projectId, transaction = null) => {
  const [memberships, globalAdmins] = await Promise.all([
    ProjectMember.findAll({
      where: { projectId },
      include: [
        {
          model: User,
          as: 'user',
          where: { isActive: true },
          attributes: ['id', 'name', 'whatsappPhone'],
        },
      ],
      transaction,
    }),
    User.findAll({
      where: {
        isActive: true,
        [Op.or]: [{ role: 'Administrator' }, { additionalRole: 'Administrator' }],
      },
      attributes: ['id', 'name', 'whatsappPhone'],
      transaction,
    }),
  ]);

  const byId = new Map();
  memberships.forEach((m) => {
    if (m.user) byId.set(Number(m.user.id), m.user);
  });
  globalAdmins.forEach((u) => {
    byId.set(Number(u.id), u);
  });
  return Array.from(byId.values());
};

const validateProjectAssignees = async (assigneeIds, projectId, transaction) => {
  if (!assigneeIds || assigneeIds.length === 0) return;
  const allowedUsers = await getAuthorizedProjectUsers(projectId, transaction);
  const allowedSet = new Set(allowedUsers.map((u) => Number(u.id)));
  const invalid = assigneeIds.filter((id) => !allowedSet.has(Number(id)));
  if (invalid.length > 0) {
    const err = new Error('All assignees must be active members of this project.');
    err.statusCode = 400;
    throw err;
  }
};

const TICKET_INCLUDE_LIST = [
  { model: User, as: 'reporter' },
  {
    model: TicketAssignee,
    as: 'assigneeLinks',
    include: [{ model: User, as: 'user' }],
  },
  { model: TicketAttachment, as: 'attachments' },
  {
    model: Ticket,
    as: 'parent',
    attributes: ['id', 'projectId', 'ticketId', 'title', 'type', 'status'],
  },
  {
    model: Ticket,
    as: 'children',
    attributes: ['id', 'projectId', 'ticketId', 'title', 'type', 'status'],
  },
];

const TICKET_INCLUDE_DETAIL = [
  { model: User, as: 'reporter' },
  {
    model: TicketAssignee,
    as: 'assigneeLinks',
    separate: true,
    include: [{ model: User, as: 'user' }],
  },
  { model: TicketAttachment, as: 'attachments', separate: true },
  {
    model: TicketComment,
    as: 'comments',
    separate: true,
    include: [
      { model: User, as: 'author' },
      { model: TicketAttachment, as: 'attachments' },
    ],
  },
  { model: TicketActivityHistory, as: 'activityHistory', separate: true },
  {
    model: Ticket,
    as: 'parent',
    attributes: ['id', 'projectId', 'ticketId', 'sequenceNumber', 'title', 'type', 'priority', 'status', 'module', 'deadline', 'parentId'],
  },
  {
    model: Ticket,
    as: 'children',
    separate: true,
    attributes: ['id', 'projectId', 'ticketId', 'sequenceNumber', 'title', 'type', 'priority', 'status', 'module', 'deadline', 'parentId'],
    include: [
      {
        model: TicketAssignee,
        as: 'assigneeLinks',
        include: [{ model: User, as: 'user' }],
      },
    ],
  },
  {
    model: TicketLink,
    as: 'outgoingLinks',
    separate: true,
    include: [
      {
        model: Ticket,
        as: 'targetTicket',
        attributes: ['id', 'projectId', 'ticketId', 'sequenceNumber', 'title', 'type', 'priority', 'status', 'module', 'deadline', 'parentId'],
      },
    ],
  },
  {
    model: TicketLink,
    as: 'incomingLinks',
    separate: true,
    include: [
      {
        model: Ticket,
        as: 'sourceTicket',
        attributes: ['id', 'projectId', 'ticketId', 'sequenceNumber', 'title', 'type', 'priority', 'status', 'module', 'deadline', 'parentId'],
      },
    ],
  },
];

const findTicketByParam = async (rawParam, include = TICKET_INCLUDE_DETAIL, transaction = null) => {
  const raw = String(rawParam || '').trim();
  if (!raw) return null;

  if (TICKET_CODE_REGEX.test(raw)) {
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
  return TicketActivityHistory.create(
    { ticketId, text, displayTime, sortOrder: 0 },
    { transaction }
  );
};

const getSubtreeDepth = async (rootId, transaction, depth = 1, visited = new Set()) => {
  if (!rootId || visited.has(rootId)) return depth;
  visited.add(rootId);
  const children = await Ticket.findAll({
    where: { parentId: rootId },
    attributes: ['id'],
    transaction,
  });
  if (children.length === 0) return depth;
  let maxChildDepth = depth;
  for (const child of children) {
    const d = await getSubtreeDepth(child.id, transaction, depth + 1, visited);
    if (d > maxChildDepth) maxChildDepth = d;
  }
  return maxChildDepth;
};

const validateParentAssignment = async ({
  ticketId = null,
  ticketType,
  parentParam,
  projectId,
  transaction,
}) => {
  if (parentParam === undefined || parentParam === null || parentParam === '') {
    return null;
  }

  const parent = await findTicketByParam(parentParam, [], transaction);
  if (!parent) {
    const err = new Error('Parent ticket not found.');
    err.statusCode = 404;
    throw err;
  }

  if (Number(parent.projectId) !== Number(projectId)) {
    const err = new Error('Parent ticket must belong to the same project.');
    err.statusCode = 400;
    throw err;
  }

  if (ticketId && Number(parent.id) === Number(ticketId)) {
    const err = new Error('A ticket cannot be its own parent.');
    err.statusCode = 400;
    throw err;
  }

  if (ticketType === 'Epic') {
    const err = new Error('An Epic cannot be nested under a parent ticket.');
    err.statusCode = 400;
    throw err;
  }

  if (parent.type === 'Subtask') {
    const err = new Error('A Subtask cannot have child tickets.');
    err.statusCode = 400;
    throw err;
  }

  if (ticketType === 'Story' && parent.type !== 'Epic') {
    const err = new Error('A Story can only be nested under an Epic.');
    err.statusCode = 400;
    throw err;
  }

  // Walk up ancestry to detect cycles and measure parent depth
  let parentDepth = 1;
  let cursorParentId = parent.parentId;
  const visited = new Set([Number(parent.id)]);
  while (cursorParentId) {
    if (ticketId && Number(cursorParentId) === Number(ticketId)) {
      const err = new Error('Circular parent-child relationship is not allowed.');
      err.statusCode = 400;
      throw err;
    }
    if (visited.has(Number(cursorParentId))) break;
    visited.add(Number(cursorParentId));
    const ancestor = await Ticket.findByPk(cursorParentId, {
      attributes: ['id', 'parentId'],
      transaction,
    });
    if (!ancestor) break;
    parentDepth += 1;
    cursorParentId = ancestor.parentId;
  }

  const subtreeDepth = ticketId ? await getSubtreeDepth(ticketId, transaction) : 1;
  if (parentDepth + subtreeDepth > 3) {
    const err = new Error(
      'Maximum ticket hierarchy depth of 3 levels (Epic → Story/Task → Subtask) exceeded.'
    );
    err.statusCode = 400;
    throw err;
  }

  return parent;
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

    const projectId = req.project.id;
    const where = { projectId };
    if (includeDrafts !== 'true') {
      where.status = { [Op.ne]: 'DRAFT' };
    }

    if (search && search.trim()) {
      const term = `%${search.trim()}%`;
      const projectUsers = await getAuthorizedProjectUsers(projectId);
      const matchingUserIds = projectUsers
        .filter((u) => String(u.name || '').toLowerCase().includes(search.trim().toLowerCase()))
        .map((u) => u.id);
      let assigneeMatchedTicketIds = [];
      if (matchingUserIds.length > 0) {
        const assigneeLinks = await TicketAssignee.findAll({
          where: { userId: { [Op.in]: matchingUserIds } },
          attributes: ['ticketId'],
        });
        assigneeMatchedTicketIds = assigneeLinks.map((l) => l.ticketId);
      }

      const searchOr = [
        { ticketId: { [Op.like]: term } },
        { title: { [Op.like]: term } },
        { type: { [Op.like]: term } },
        { status: { [Op.like]: term } },
        { module: { [Op.like]: term } },
        { description: { [Op.like]: term } },
      ];
      if (assigneeMatchedTicketIds.length > 0) {
        searchOr.push({ id: { [Op.in]: assigneeMatchedTicketIds } });
      }
      where[Op.or] = searchOr;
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
    } else if (deadline === 'today') {
      const endOfToday = new Date(now);
      endOfToday.setUTCHours(23, 59, 59, 999);
      where.deadline = { [Op.between]: [now, endOfToday] };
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

const loadTicketDetailById = async (ticketId) => {
  try {
    return await Ticket.findByPk(ticketId, {
      include: TICKET_INCLUDE_DETAIL,
    });
  } catch (err) {
    console.error(`[ticketDetail] Detail query failed for ticket ${ticketId}: ${err.message}`);
    const base = await Ticket.findByPk(ticketId, {
      include: TICKET_INCLUDE_LIST,
    });
    if (!base) return null;

    const safeLoad = async (label, fn, fallback = []) => {
      try {
        return await fn();
      } catch (subErr) {
        console.error(`[ticketDetail] ${label} query failed for ticket ${ticketId}: ${subErr.message}`);
        return fallback;
      }
    };

    const [comments, activityHistory, children, outgoingLinks, incomingLinks] = await Promise.all([
      safeLoad('comments', () =>
        TicketComment.findAll({
          where: { ticketId: base.id },
          include: [
            { model: User, as: 'author' },
            { model: TicketAttachment, as: 'attachments' },
          ],
        })
      ),
      safeLoad('activityHistory', () =>
        TicketActivityHistory.findAll({ where: { ticketId: base.id } })
      ),
      safeLoad('children', () =>
        Ticket.findAll({
          where: { parentId: base.id, projectId: base.projectId },
          attributes: [
            'id',
            'projectId',
            'ticketId',
            'sequenceNumber',
            'title',
            'type',
            'priority',
            'status',
            'module',
            'deadline',
            'parentId',
          ],
          include: [
            {
              model: TicketAssignee,
              as: 'assigneeLinks',
              include: [{ model: User, as: 'user' }],
            },
          ],
        })
      ),
      safeLoad('outgoingLinks', () =>
        TicketLink.findAll({
          where: { sourceTicketId: base.id },
          include: [
            {
              model: Ticket,
              as: 'targetTicket',
              attributes: [
                'id',
                'projectId',
                'ticketId',
                'sequenceNumber',
                'title',
                'type',
                'priority',
                'status',
                'module',
                'deadline',
                'parentId',
              ],
            },
          ],
        })
      ),
      safeLoad('incomingLinks', () =>
        TicketLink.findAll({
          where: { targetTicketId: base.id },
          include: [
            {
              model: Ticket,
              as: 'sourceTicket',
              attributes: [
                'id',
                'projectId',
                'ticketId',
                'sequenceNumber',
                'title',
                'type',
                'priority',
                'status',
                'module',
                'deadline',
                'parentId',
              ],
            },
          ],
        })
      ),
    ]);

    base.setDataValue('comments', comments);
    base.comments = comments;
    base.setDataValue('activityHistory', activityHistory);
    base.activityHistory = activityHistory;
    base.setDataValue('children', children);
    base.children = children;
    base.setDataValue('outgoingLinks', outgoingLinks);
    base.outgoingLinks = outgoingLinks;
    base.setDataValue('incomingLinks', incomingLinks);
    base.incomingLinks = incomingLinks;
    return base;
  }
};

const getTicketById = async (req, res, next) => {
  try {
    const raw = String(req.params.id || '').trim();
    if (!raw) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }

    let baseRow = null;
    if (TICKET_CODE_REGEX.test(raw)) {
      baseRow = await Ticket.findOne({
        where: { ticketId: raw.toUpperCase() },
        attributes: ['id', 'projectId'],
      });
    } else {
      const numId = Number(raw);
      if (Number.isInteger(numId) && numId > 0) {
        baseRow = await Ticket.findByPk(numId, { attributes: ['id', 'projectId'] });
      }
    }

    if (!baseRow) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }

    await authorizeProjectForRecord(req, baseRow.projectId);

    const ticket = await loadTicketDetailById(baseRow.id);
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
      parentId = null,
      expectedBehaviour = '',
      actualBehaviour = '',
      stepsToReproduce = '',
      device = '',
      operatingSystem = '',
      appVersion = '',
      isDraft = false,
      attachmentsMeta = [],
    } = req.body;

    if (!ALLOWED_TICKET_TYPES.has(type)) {
      return res.status(400).json({ message: 'Invalid ticket type.' });
    }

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

    const project = req.project;
    const counterKey = `project:${project.id}:tickets`;

    const createdTicketId = await runTransactionWithRetry(async (t) => {
      await validateProjectAssignees(parsedAssignees, project.id, t);

      let counterRow = await TicketCounter.findByPk(counterKey, {
        transaction: t,
        lock: t.LOCK.UPDATE,
      });

      if (!counterRow) {
        await sequelize.query(
          `INSERT IGNORE INTO ticket_counters (counter_key, last_sequence)
           SELECT :counterKey, COALESCE(MAX(sequence_number), 0)
           FROM tickets
           WHERE project_id = :projectId`,
          {
            replacements: { counterKey, projectId: project.id },
            transaction: t,
          }
        );
        counterRow = await TicketCounter.findByPk(counterKey, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
      }

      const seq = Number(counterRow.lastSequence) + 1;
      await counterRow.update({ lastSequence: seq }, { transaction: t });
      const ticketCode = `${project.projectKey}-${String(seq).padStart(3, '0')}`;

      const resolvedParent = await validateParentAssignment({
        ticketType: type,
        parentParam: parentId,
        projectId: project.id,
        transaction: t,
      });

      const ticket = await Ticket.create(
        {
          projectId: project.id,
          ticketId: ticketCode,
          sequenceNumber: seq,
          title: title.trim(),
          description: sanitizedDescription,
          type,
          priority: String(priority).toUpperCase(),
          status: draftFlag ? 'DRAFT' : 'TODO',
          module: moduleName,
          reporterId: req.user.id,
          parentId: resolvedParent ? resolvedParent.id : null,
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
            projectId: project.id,
            actorId: req.user.id,
            action: 'created',
            ticketRefId: ticket.id,
            ticketCode: ticket.ticketId,
            description: `${req.user.name} created ${ticket.ticketId}`,
            displayTime: formatTimeLabel(now),
          },
          { transaction: t }
        );

        let assigneeSummary = '';
        if (parsedAssignees.length > 0) {
          const assigneeUsers = await User.findAll({
            where: { id: parsedAssignees },
            attributes: ['id', 'name'],
            transaction: t,
          });
          const names = assigneeUsers.map((u) => u.name).filter(Boolean);
          if (names.length > 0) {
            assigneeSummary = ` · Assigned to ${names.join(', ')}`;
          }
        }

        await notifyTeam({
          projectId: project.id,
          actorId: req.user.id,
          category: 'Ticket created',
          title: `${req.user.name} created ${ticket.type} ${ticket.ticketId}.`,
          message: `${ticket.title}${assigneeSummary}`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return ticket.id;
    });

    let populated = null;
    try {
      populated = await loadTicketDetailById(createdTicketId);
    } catch (popErr) {
      console.error(`[createTicket] Post-commit load failed for ${createdTicketId}: ${popErr.message}`);
      populated = await Ticket.findByPk(createdTicketId, { include: TICKET_INCLUDE_LIST });
    }
    if (!draftFlag && populated) {
      await emitTicketCreatedEvent({
        populated,
        actor: req.user,
        attachmentCount: (populated.attachments || []).length,
      });
    }
    res.status(201).json({ ticket: serializeTicket(populated) });
  } catch (err) {
    await deleteStoredFiles(uploadedFiles).catch(() => {});
    next(err);
  }
};

const assertStatusTransitionAllowed = async ({
  ticket,
  nextStatus,
  reqUser,
  capabilities,
  transaction,
}) => {
  const previousStatus = ticket.status;
  if (!nextStatus || nextStatus === previousStatus) return;

  if (!capabilities?.canWriteWork) {
    const err = new Error('Read-only project members cannot change ticket status.');
    err.statusCode = 403;
    throw err;
  }

  if (nextStatus === 'VERIFIED' && !capabilities?.canVerifyQa) {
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
      Boolean(capabilities?.canVerifyQa);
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

    const txResult = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const { capabilities } = await authorizeProjectForRecord(req, ticket.projectId, {
        requireActive: true,
      });

      if (!capabilities.canWriteWork) {
        const err = new Error('Read-only project members cannot change ticket status.');
        err.statusCode = 403;
        throw err;
      }

      if (status === 'VERIFIED' && !capabilities.canVerifyQa) {
        const err = new Error('Verification restricted. Only authorized testers can verify a ticket.');
        err.statusCode = 403;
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
        return {
          ticketId: ticket.id,
          previousStatus,
          nextStatus: status,
          historyId: null,
        };
      }

      await assertStatusTransitionAllowed({
        ticket,
        nextStatus: status,
        reqUser: req.user,
        capabilities,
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

      const historyRow = await prependHistory(ticket.id, historyLabel, formatHistoryTime(now), t);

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
          projectId: ticket.projectId,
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
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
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
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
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
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} verified ${ticket.ticketId}.`,
          message: `${req.user.name} marked ${ticket.ticketId} as VERIFIED.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else if (previousStatus === 'TODO' && status === 'IN PROGRESS') {
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} started work on ${ticket.ticketId}.`,
          message: `${req.user.name} moved ${ticket.ticketId} to IN PROGRESS.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else if (previousStatus === 'IN PROGRESS' && status === 'TODO') {
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} stopped work on ${ticket.ticketId}.`,
          message: `${req.user.name} moved ${ticket.ticketId} back to TODO.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else if (previousStatus === 'DRAFT' && status === 'TODO') {
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Ticket created',
          title: `${req.user.name} published ${ticket.type} ${ticket.ticketId}.`,
          message: ticket.title,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      } else {
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Status change',
          title: `${req.user.name} moved ${ticket.ticketId} to ${status}.`,
          message: `${req.user.name} updated status of ${ticket.ticketId} to ${status}.`,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return {
        ticketId: ticket.id,
        previousStatus,
        nextStatus: status,
        historyId: historyRow.id,
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    if (txResult.historyId) {
      await emitTicketStatusEvent({
        populated,
        previousStatus: txResult.previousStatus,
        nextStatus: txResult.nextStatus,
        historyId: txResult.historyId,
        actor: req.user,
        idempotencyToken: req.get('X-Idempotency-Key') || '',
      });
    }
    res.json({ ticket: serializeTicket(populated) });
  } catch (err) {
    next(err);
  }
};

const updateTicket = async (req, res, next) => {
  try {
    const txResult = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const { capabilities } = await authorizeProjectForRecord(req, ticket.projectId, {
        requireActive: true,
      });

      if (!capabilities.canWriteWork) {
        const err = new Error('Read-only project members cannot edit tickets.');
        err.statusCode = 403;
        throw err;
      }

      if (req.body.status === 'VERIFIED' && !capabilities.canVerifyQa) {
        const err = new Error('Verification restricted. Only authorized testers can verify a ticket.');
        err.statusCode = 403;
        throw err;
      }

      const beforeTicket = {
        title: ticket.title,
        description: ticket.description,
        type: ticket.type,
        priority: ticket.priority,
        status: ticket.status,
        module: ticket.module,
        deadline: ticket.deadline,
        parentId: ticket.parentId,
        expectedBehaviour: ticket.expectedBehaviour,
        actualBehaviour: ticket.actualBehaviour,
        stepsToReproduce: ticket.stepsToReproduce,
        device: ticket.device,
        operatingSystem: ticket.operatingSystem,
        appVersion: ticket.appVersion,
        isDraft: Boolean(ticket.isDraft),
      };

      const beforeParent = ticket.parentId
        ? await Ticket.findByPk(ticket.parentId, { attributes: ['id', 'ticketId'], transaction: t })
        : null;
      const beforeParentCode = beforeParent?.ticketId || '';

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
          capabilities,
          transaction: t,
        });
      }

      const nextType = req.body.type !== undefined ? req.body.type : ticket.type;
      if (!ALLOWED_TICKET_TYPES.has(nextType)) {
        const err = new Error('Invalid ticket type.');
        err.statusCode = 400;
        throw err;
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
          } else if (field === 'priority') {
            updates.priority = String(req.body.priority).toUpperCase();
          } else {
            updates[field] = req.body[field];
          }
        }
      });

      if (updates.status && beforeTicket.status === 'DRAFT' && updates.status !== 'DRAFT') {
        updates.isDraft = false;
      }

      let afterParentCode = beforeParentCode;
      const nextParentParam =
        req.body.parentId !== undefined ? req.body.parentId : ticket.parentId;
      if (req.body.parentId !== undefined || req.body.type !== undefined) {
        if (nextType === 'Subtask') {
          const childCount = await Ticket.count({
            where: { parentId: ticket.id },
            transaction: t,
          });
          if (childCount > 0) {
            const err = new Error('A Subtask cannot have child tickets.');
            err.statusCode = 400;
            throw err;
          }
        }
        const resolvedParent = await validateParentAssignment({
          ticketId: ticket.id,
          ticketType: nextType,
          parentParam: nextParentParam,
          projectId: ticket.projectId,
          transaction: t,
        });
        if (req.body.parentId !== undefined) {
          updates.parentId = resolvedParent ? resolvedParent.id : null;
          afterParentCode = resolvedParent?.ticketId || '';
        }
      }

      const prevDeadlineKey = formatDateOnlyKey(ticket.deadline);
      const nextDeadlineKey =
        req.body.deadline !== undefined
          ? formatDateOnlyKey(req.body.deadline || null)
          : prevDeadlineKey;
      const deadlineChanged =
        req.body.deadline !== undefined && prevDeadlineKey !== nextDeadlineKey;

      if (deadlineChanged) {
        const assigneeRowsForPerm = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          attributes: ['userId'],
          transaction: t,
        });
        const isAssignedForDeadline = assigneeRowsForPerm.some(
          (a) => Number(a.userId) === Number(req.user.id)
        );
        const isReporterForDeadline = Number(ticket.reporterId) === Number(req.user.id);
        const isAdminForDeadline =
          isGlobalAdmin(req.user) || Boolean(capabilities.canManageMembers);
        if (!isAssignedForDeadline && !isReporterForDeadline && !isAdminForDeadline) {
          const err = new Error(
            'Only assigned members, the reporter, or an Administrator can change the due date.'
          );
          err.statusCode = 403;
          throw err;
        }
      }

      if (Object.keys(updates).length > 0) {
        await ticket.update(updates, { transaction: t });
      }

      if (deadlineChanged && !ticket.isDraft) {
        await notifyTeam({
          projectId: ticket.projectId,
          actorId: req.user.id,
          category: 'Due date',
          title: nextDeadlineKey
            ? `${req.user.name} set due date on ${ticket.ticketId} to ${nextDeadlineKey}.`
            : `${req.user.name} cleared due date on ${ticket.ticketId}.`,
          message: ticket.title,
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(new Date()),
          transaction: t,
        });
      }

      let assigneesChanged = false;
      let previousAssigneeUsers = [];
      let nextAssigneeUsers = [];

      if (req.body.assignees !== undefined) {
        const raw = Array.isArray(req.body.assignees) ? req.body.assignees : [];
        const assigneeIds = [
          ...new Set(
            raw.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
          ),
        ];
        await validateProjectAssignees(assigneeIds, ticket.projectId, t);
        const previousAssignees = await TicketAssignee.findAll({
          where: { ticketId: ticket.id },
          include: [{ model: User, as: 'user', attributes: ['id', 'name', 'whatsappPhone'] }],
          order: [['position', 'ASC']],
          transaction: t,
        });
        const prevSet = new Set(previousAssignees.map((a) => Number(a.userId)));
        const nextSet = new Set(assigneeIds);
        assigneesChanged =
          prevSet.size !== nextSet.size || assigneeIds.some((id) => !prevSet.has(id));
        previousAssigneeUsers = previousAssignees
          .map((a) => a.user)
          .filter(Boolean)
          .map((u) => ({
            id: u.id,
            name: u.name,
            whatsappPhone: u.whatsappPhone || '',
          }));

        await TicketAssignee.destroy({ where: { ticketId: ticket.id }, transaction: t });
        for (let i = 0; i < assigneeIds.length; i += 1) {
          await TicketAssignee.create(
            { ticketId: ticket.id, userId: assigneeIds[i], position: i },
            { transaction: t }
          );
        }

        if (assigneesChanged && assigneeIds.length > 0) {
          const nextUsers = await User.findAll({
            where: { id: assigneeIds },
            attributes: ['id', 'name', 'whatsappPhone'],
            transaction: t,
          });
          const byId = Object.fromEntries(nextUsers.map((u) => [Number(u.id), u]));
          nextAssigneeUsers = assigneeIds
            .map((id) => byId[id])
            .filter(Boolean)
            .map((u) => ({
              id: u.id,
              name: u.name,
              whatsappPhone: u.whatsappPhone || '',
            }));
        }

        if (assigneesChanged && !ticket.isDraft) {
          const prefs = await getWorkspacePreferences(t);
          if (prefs.prefAssignment) {
            await notifyTeam({
              projectId: ticket.projectId,
              actorId: req.user.id,
              category: 'Assignment',
              title: `${req.user.name} updated assignees on ${ticket.ticketId}.`,
              message: ticket.title,
              subLabel: `${ticket.ticketId} · ${ticket.module}`,
              ticketCode: ticket.ticketId,
              actionUrl: `/tickets/${ticket.ticketId}`,
              displayTime: formatTimeLabel(new Date()),
              transaction: t,
            });
          }
        }
      }

      const nextStatus = updates.status !== undefined ? updates.status : beforeTicket.status;
      const statusChanged = beforeTicket.status !== nextStatus;
      const changedFields = computeTicketFieldDiffs(
        beforeTicket,
        { ...beforeTicket, ...updates },
        { beforeParentCode, afterParentCode }
      );

      const historyRow = await prependHistory(
        ticket.id,
        `${req.user.name} updated ticket`,
        formatHistoryTime(new Date()),
        t
      );

      return {
        ticketId: ticket.id,
        historyId: historyRow.id,
        previousStatus: beforeTicket.status,
        nextStatus,
        statusChanged,
        nextIsDraft: Boolean(nextStatus === 'DRAFT' || ticket.isDraft),
        assigneesChanged,
        previousAssigneeUsers,
        nextAssigneeUsers,
        changedFields,
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    const idempotencyToken = req.get('X-Idempotency-Key') || '';
    if (txResult.statusChanged) {
      await emitTicketStatusEvent({
        populated,
        previousStatus: txResult.previousStatus,
        nextStatus: txResult.nextStatus,
        historyId: txResult.historyId,
        actor: req.user,
        idempotencyToken,
      });
    }
    if (!txResult.nextIsDraft) {
      if (txResult.assigneesChanged) {
        await emitTicketReassignedEvent({
          populated,
          previousUsers: txResult.previousAssigneeUsers,
          newUsers: txResult.nextAssigneeUsers,
          historyId: txResult.historyId,
          actor: req.user,
          idempotencyToken,
        });
      }
      if (txResult.changedFields.length > 0) {
        await emitTicketUpdatedEvent({
          populated,
          changedFields: txResult.changedFields,
          historyId: txResult.historyId,
          actor: req.user,
          idempotencyToken,
        });
      }
    }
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

    const preTicket = await findTicketByParam(req.params.id, []);
    if (!preTicket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }
    const { capabilities } = await authorizeProjectForRecord(req, preTicket.projectId, {
      requireActive: true,
    });
    if (!capabilities.canWriteWork) {
      return res.status(403).json({ message: 'Read-only project members cannot add comments.' });
    }

    const now = new Date();
    uploadedFiles = await persistUploadedFiles(req.files);

    const txResult = await sequelize.transaction(async (t) => {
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
          projectId: ticket.projectId,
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
      const projectUsers = await getAuthorizedProjectUsers(ticket.projectId, t);
      const mentionedUserIds = extractMentionedUserIds(text.trim(), projectUsers);
      const mentionedSet = new Set(mentionedUserIds.map((id) => Number(id)));
      const mentionedUsers = projectUsers
        .filter((u) => mentionedSet.has(Number(u.id)))
        .map((u) => ({
          id: u.id,
          name: u.name,
          whatsappPhone: u.whatsappPhone || '',
        }));

      if (prefs.prefComment || mentionedUserIds.length > 0) {
        await notifyTeamWithMentions({
          projectId: ticket.projectId,
          actorId: req.user.id,
          mentionedUserIds,
          mentionTitle: `${req.user.name} mentioned you on ${ticket.ticketId}.`,
          mentionMessage: text.trim().slice(0, 160),
          defaultCategory: 'Comment',
          defaultTitle: `${req.user.name} commented on ${ticket.ticketId}.`,
          defaultMessage: text.trim().slice(0, 160),
          sendDefaultComments: Boolean(prefs.prefComment),
          subLabel: `${ticket.ticketId} · ${ticket.module}`,
          ticketCode: ticket.ticketId,
          actionUrl: `/tickets/${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
          transaction: t,
        });
      }

      return {
        ticketId: ticket.id,
        commentId: comment.id,
        wasDraft: Boolean(ticket.isDraft || ticket.status === 'DRAFT'),
        commentText: text.trim(),
        mentionedUsers,
        attachmentCount: uploadedFiles.length,
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    if (!txResult.wasDraft) {
      await emitCommentAddedEvent({
        populated,
        commentId: txResult.commentId,
        commentText: txResult.commentText,
        mentionedUsers: txResult.mentionedUsers,
        attachmentCount: txResult.attachmentCount,
        actor: req.user,
      });
    }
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

    const preTicket = await findTicketByParam(req.params.id, []);
    if (!preTicket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }
    const { capabilities } = await authorizeProjectForRecord(req, preTicket.projectId, {
      requireActive: true,
    });
    if (!capabilities.canWriteWork) {
      return res
        .status(403)
        .json({ message: 'Read-only project members cannot upload attachments.' });
    }

    const now = new Date();
    uploadedFiles = await persistUploadedFiles(files);

    const txResult = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      let firstAttachmentId = null;
      for (const att of uploadedFiles) {
        const createdAtt = await TicketAttachment.create(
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
        if (!firstAttachmentId) {
          firstAttachmentId = createdAtt.id;
        }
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
          projectId: ticket.projectId,
          actorId: req.user.id,
          action: 'updated',
          ticketRefId: ticket.id,
          ticketCode: ticket.ticketId,
          description: `${req.user.name} attached ${fileCount} file${fileCount > 1 ? 's' : ''} to ${ticket.ticketId}`,
          displayTime: formatTimeLabel(now),
        },
        { transaction: t }
      );

      return {
        ticketId: ticket.id,
        firstAttachmentId,
        wasDraft: Boolean(ticket.isDraft || ticket.status === 'DRAFT'),
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    if (!txResult.wasDraft) {
      await emitAttachmentsAddedEvent({
        populated,
        firstAttachmentId: txResult.firstAttachmentId,
        files: uploadedFiles,
        actor: req.user,
      });
    }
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
    const { capabilities } = await authorizeProjectForRecord(req, ticket.projectId, {
      requireActive: true,
    });
    if (!capabilities.canDeleteTicket) {
      return res.status(403).json({
        message: 'Only Project Admins or Global Administrators can delete tickets.',
      });
    }
    const ticketProjectId = ticket.projectId;
    const ticketDbId = ticket.id;
    const code = ticket.ticketId;
    const ticketType = ticket.type;
    const ticketTitle = ticket.title;
    const ticketModule = ticket.module;
    const wasDraft = Boolean(ticket.isDraft || ticket.status === 'DRAFT');
    const storedFiles = (ticket.attachments || []).map((a) => ({ filename: a.filename }));
    await sequelize.transaction(async (t) => {
      // Preserve child tickets as standalone tickets when a parent is deleted
      await Ticket.update(
        { parentId: null },
        { where: { parentId: ticket.id }, transaction: t }
      );
      await ticket.destroy({ transaction: t });
      if (!wasDraft) {
        await notifyTeam({
          projectId: ticketProjectId,
          actorId: req.user.id,
          category: 'Ticket deleted',
          title: `${req.user.name} deleted ${code}.`,
          message: ticketTitle,
          subLabel: `${code} · ${ticketModule}`,
          ticketCode: code,
          actionUrl: '/tickets',
          displayTime: formatTimeLabel(new Date()),
          transaction: t,
        });
      }
    });
    await deleteStoredFiles(storedFiles).catch(() => {});
    if (!wasDraft) {
      await emitTicketDeletedEvent({
        projectId: ticketProjectId,
        ticketDbId,
        ticketCode: code,
        ticketType,
        title: ticketTitle,
        moduleName: ticketModule,
        actor: req.user,
      });
    }
    res.json({ message: `${code} deleted.` });
  } catch (err) {
    next(err);
  }
};

const addTicketLink = async (req, res, next) => {
  try {
    const { targetTicketId, linkType = 'relates_to' } = req.body;
    if (!ALLOWED_LINK_TYPES.has(linkType)) {
      return res.status(400).json({ message: 'Invalid ticket relationship type.' });
    }
    if (!targetTicketId) {
      return res.status(400).json({ message: 'Target ticket is required.' });
    }

    const txResult = await sequelize.transaction(async (t) => {
      const source = await findTicketByParam(req.params.id, [], t);
      if (!source) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const { capabilities } = await authorizeProjectForRecord(req, source.projectId, {
        requireActive: true,
      });
      if (!capabilities.canWriteWork) {
        const err = new Error('Read-only project members cannot link tickets.');
        err.statusCode = 403;
        throw err;
      }

      const target = await findTicketByParam(targetTicketId, [], t);
      if (!target) {
        const err = new Error('Target ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      if (Number(source.projectId) !== Number(target.projectId)) {
        const err = new Error('Ticket links can only be created between tickets in the same project.');
        err.statusCode = 400;
        throw err;
      }

      if (Number(source.id) === Number(target.id)) {
        const err = new Error('A ticket cannot be linked to itself.');
        err.statusCode = 400;
        throw err;
      }

      const existing = await TicketLink.findOne({
        where: {
          sourceTicketId: source.id,
          targetTicketId: target.id,
          linkType,
        },
        transaction: t,
      });

      if (existing) {
        const err = new Error('This relationship already exists.');
        err.statusCode = 409;
        throw err;
      }

      const createdLink = await TicketLink.create(
        {
          sourceTicketId: source.id,
          targetTicketId: target.id,
          linkType,
          createdById: req.user.id,
        },
        { transaction: t }
      );

      await prependHistory(
        source.id,
        `${req.user.name} linked ${target.ticketId} (${linkType.replace(/_/g, ' ')})`,
        formatHistoryTime(new Date()),
        t
      );

      return {
        ticketId: source.id,
        linkId: createdLink.id,
        linkType,
        sourceTicket: {
          id: source.id,
          ticketId: source.ticketId,
          title: source.title,
          status: source.status,
          isDraft: source.isDraft,
        },
        targetTicket: {
          id: target.id,
          ticketId: target.ticketId,
          title: target.title,
          status: target.status,
          isDraft: target.isDraft,
        },
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    await emitTicketLinkEvent({
      action: 'added',
      linkId: txResult.linkId,
      sourceTicket: txResult.sourceTicket,
      targetTicket: txResult.targetTicket,
      linkType: txResult.linkType,
      actor: req.user,
    });
    res.status(201).json({ ticket: serializeTicket(populated) });
  } catch (err) {
    next(err);
  }
};

const removeTicketLink = async (req, res, next) => {
  try {
    const linkId = Number(req.params.linkId);
    if (!Number.isInteger(linkId) || linkId <= 0) {
      return res.status(404).json({ message: 'Ticket link not found.' });
    }

    const txResult = await sequelize.transaction(async (t) => {
      const ticket = await findTicketByParam(req.params.id, [], t);
      if (!ticket) {
        const err = new Error('Ticket not found.');
        err.statusCode = 404;
        throw err;
      }

      const { capabilities } = await authorizeProjectForRecord(req, ticket.projectId, {
        requireActive: true,
      });
      if (!capabilities.canWriteWork) {
        const err = new Error('Read-only project members cannot remove ticket links.');
        err.statusCode = 403;
        throw err;
      }

      const link = await TicketLink.findOne({
        where: {
          id: linkId,
          [Op.or]: [{ sourceTicketId: ticket.id }, { targetTicketId: ticket.id }],
        },
        transaction: t,
      });
      if (!link) {
        const err = new Error('Ticket link not found.');
        err.statusCode = 404;
        throw err;
      }

      const [sourceTicket, targetTicket] = await Promise.all([
        Ticket.findByPk(link.sourceTicketId, {
          attributes: ['id', 'ticketId', 'title', 'status', 'isDraft'],
          transaction: t,
        }),
        Ticket.findByPk(link.targetTicketId, {
          attributes: ['id', 'ticketId', 'title', 'status', 'isDraft'],
          transaction: t,
        }),
      ]);
      const removedLinkType = link.linkType;

      await link.destroy({ transaction: t });
      await prependHistory(
        ticket.id,
        `${req.user.name} removed a ticket link`,
        formatHistoryTime(new Date()),
        t
      );

      return {
        ticketId: ticket.id,
        linkId,
        linkType: removedLinkType,
        sourceTicket: sourceTicket
          ? {
              id: sourceTicket.id,
              ticketId: sourceTicket.ticketId,
              title: sourceTicket.title,
              status: sourceTicket.status,
              isDraft: sourceTicket.isDraft,
            }
          : null,
        targetTicket: targetTicket
          ? {
              id: targetTicket.id,
              ticketId: targetTicket.ticketId,
              title: targetTicket.title,
              status: targetTicket.status,
              isDraft: targetTicket.isDraft,
            }
          : null,
      };
    });

    const populated = await loadTicketDetailById(txResult.ticketId);
    if (txResult.sourceTicket && txResult.targetTicket) {
      await emitTicketLinkEvent({
        action: 'removed',
        linkId: txResult.linkId,
        sourceTicket: txResult.sourceTicket,
        targetTicket: txResult.targetTicket,
        linkType: txResult.linkType,
        actor: req.user,
      });
    }
    res.json({ ticket: serializeTicket(populated) });
  } catch (err) {
    next(err);
  }
};

const requireTicketWriteAccess = async (req, res, next) => {
  try {
    const ticket = await findTicketByParam(req.params.id, []);
    if (!ticket) {
      return res.status(404).json({ message: 'Ticket not found.' });
    }
    const { capabilities } = await authorizeProjectForRecord(req, ticket.projectId, {
      requireActive: true,
    });
    if (!capabilities.canWriteWork) {
      return res.status(403).json({ message: 'Read-only project members cannot modify tickets.' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  requireTicketWriteAccess,
  getTickets,
  getTicketById,
  createTicket,
  updateTicketStatus,
  updateTicket,
  addComment,
  addAttachments,
  deleteTicket,
  addTicketLink,
  removeTicketLink,
};
