const crypto = require('crypto');
const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const {
  User,
  Ticket,
  TicketAssignee,
  Notification,
  ProjectMember,
} = require('../models/sql');
const {
  resolveOptionalProjectContext,
  getAuthorizedProjectIdsForUser,
} = require('../middleware/projectContext');
const { isGlobalAdmin } = require('../utils/rolePermissions');
const {
  serializeUser,
  serializeTicket,
  serializeNotification,
} = require('../utils/sqlSerializers');
const { buildMemberWorkload } = require('../utils/workloadStats');
const { SUPPORTED_ROLES, hasRole } = require('../utils/rolePermissions');
const { emitTeamMemberEvent } = require('../services/whatsappEventService');
const { normalizeWhatsappDigits } = require('../utils/whatsappMessageFormatter');

const getUsers = async (req, res, next) => {
  try {
    const ctx = await resolveOptionalProjectContext(req);
    if (ctx.provided) {
      const memberships = await ProjectMember.findAll({
        where: { projectId: ctx.project.id },
        include: [
          {
            model: User,
            as: 'user',
            where: { isActive: true },
          },
        ],
        order: [['userId', 'ASC']],
      });
      return res.json({
        users: memberships
          .map((m) =>
            m.user
              ? {
                  ...serializeUser(m.user),
                  projectRole: m.projectRole,
                }
              : null
          )
          .filter(Boolean),
      });
    }

    const users = await User.findAll({
      where: { isActive: true },
      order: [['id', 'ASC']],
    });
    return res.json({ users: users.map(serializeUser) });
  } catch (err) {
    return next(err);
  }
};

const getTeamOverview = async (req, res, next) => {
  try {
    const ctx = await resolveOptionalProjectContext(req);
    if (!ctx.provided) {
      return res.status(400).json({ message: 'Project context is required.' });
    }
    const projectId = ctx.project.id;
    const referenceNow = new Date();
    referenceNow.setUTCHours(0, 0, 0, 0);
    const [membershipsRaw, ticketsRaw] = await Promise.all([
      ProjectMember.findAll({
        where: { projectId },
        include: [
          {
            model: User,
            as: 'user',
            where: { isActive: true },
          },
        ],
        order: [['userId', 'ASC']],
      }),
      Ticket.findAll({
        where: { projectId, status: { [Op.ne]: 'DRAFT' } },
        include: [
          { model: User, as: 'reporter' },
          {
            model: TicketAssignee,
            as: 'assigneeLinks',
            include: [{ model: User, as: 'user' }],
          },
        ],
        order: [['sequenceNumber', 'ASC']],
      }),
    ]);

    const users = membershipsRaw.map((m) => serializeUser(m.user)).filter(Boolean);
    const tickets = ticketsRaw.map(serializeTicket);
    const { members, distinctTickets, summary } = buildMemberWorkload(
      users,
      tickets,
      referenceNow
    );

    return res.json({
      project: {
        id: ctx.project.id,
        projectKey: ctx.project.projectKey,
        name: ctx.project.name,
        status: ctx.project.status,
      },
      members,
      totalTickets: summary.totalTickets,
      summary,
      tickets: distinctTickets,
    });
  } catch (err) {
    return next(err);
  }
};

const getDisplayRole = (role) => {
  if (role === 'Administrator') return 'Administrator';
  if (role === 'Developer') return 'Team Member / Developer';
  return 'Team Member / Tester';
};

const inviteMember = async (req, res, next) => {
  try {
    if (!hasRole(req.user, 'Administrator')) {
      return res.status(403).json({
        message: 'Only administrators can invite workspace members.',
      });
    }

    const { name, email, role = 'Tester', password, whatsappPhone } = req.body;
    if (!name || !email) {
      return res.status(400).json({ message: 'Name and email are required.' });
    }

    if (!['Administrator', 'Developer', 'Tester'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role.' });
    }

    if (password !== undefined && password !== '' && String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const existing = await User.findOne({ where: { email: normalizedEmail } });
    if (existing) {
      return res
        .status(409)
        .json({ message: 'A workspace member with this email already exists.' });
    }

    const tones = ['blue', 'purple', 'green'];
    const tone = tones[Math.floor(Math.random() * tones.length)];
    const displayRole = getDisplayRole(role);
    const hasCustomPassword = Boolean(password && String(password).trim());
    const initialPassword = hasCustomPassword
      ? String(password)
      : crypto.randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(initialPassword, 10);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      displayRole,
      avatarInitial: name.trim().charAt(0).toUpperCase(),
      avatarTone: tone,
      whatsappPhone: normalizeWhatsappDigits(whatsappPhone).slice(0, 24),
      isActive: true,
    });

    await emitTeamMemberEvent({
      action: 'invited',
      targetUser: user,
      actor: req.user,
    });

    res.status(201).json({
      user: serializeUser(user),
      ...(hasCustomPassword ? {} : { temporaryPassword: initialPassword }),
    });
  } catch (err) {
    next(err);
  }
};

const getNotifications = async (req, res, next) => {
  try {
    const ctx = await resolveOptionalProjectContext(req);
    let where;
    if (ctx.provided) {
      where = { userId: req.user.id, projectId: ctx.project.id };
    } else if (isGlobalAdmin(req.user)) {
      where = { userId: req.user.id };
    } else {
      const authorizedProjectIds = await getAuthorizedProjectIdsForUser(req.user);
      where = {
        userId: req.user.id,
        [Op.or]: [
          { projectId: null },
          ...(authorizedProjectIds.length > 0 ? [{ projectId: authorizedProjectIds }] : []),
        ],
      };
    }

    const [notifications, unreadCount] = await Promise.all([
      Notification.findAll({
        where,
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
      Notification.count({
        where: { ...where, read: false },
      }),
    ]);
    const serialized = notifications.map(serializeNotification);
    return res.json({ notifications: serialized, unreadCount });
  } catch (err) {
    return next(err);
  }
};

const markNotificationRead = async (req, res, next) => {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    const ctx = await resolveOptionalProjectContext(req);
    const notification = await Notification.findOne({
      where: { id: notifId, userId: req.user.id },
    });
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    if (ctx.provided && notification.projectId !== ctx.project.id) {
      return res.status(403).json({ message: 'Notification does not belong to this project.' });
    }

    if (notification.projectId !== null && !isGlobalAdmin(req.user)) {
      const membership = await ProjectMember.findOne({
        where: { projectId: notification.projectId, userId: req.user.id },
      });
      if (!membership) {
        return res.status(403).json({ message: 'You do not have access to this project.' });
      }
    }

    await notification.update({ read: true });
    return res.json({ notification: serializeNotification(notification) });
  } catch (err) {
    return next(err);
  }
};

const markAllNotificationsRead = async (req, res, next) => {
  try {
    const ctx = await resolveOptionalProjectContext(req);
    let where;
    if (ctx.provided) {
      where = { userId: req.user.id, projectId: ctx.project.id, read: false };
    } else if (isGlobalAdmin(req.user)) {
      where = { userId: req.user.id, read: false };
    } else {
      const authorizedProjectIds = await getAuthorizedProjectIdsForUser(req.user);
      where = {
        userId: req.user.id,
        read: false,
        [Op.or]: [
          { projectId: null },
          ...(authorizedProjectIds.length > 0 ? [{ projectId: authorizedProjectIds }] : []),
        ],
      };
    }

    await Notification.update({ read: true }, { where });
    return res.json({ message: 'All notifications marked as read.' });
  } catch (err) {
    return next(err);
  }
};

const updateMyProfile = async (req, res, next) => {
  try {
    const { name, email, avatarTone, password, whatsappPhone } = req.body;
    const user = await User.findByPk(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const updates = {};
    if (name && name.trim()) {
      updates.name = name.trim();
      updates.avatarInitial = name.trim().charAt(0).toUpperCase();
    }
    if (email && email.trim()) {
      updates.email = email.toLowerCase().trim();
    }
    if (avatarTone && ['blue', 'purple', 'green'].includes(avatarTone)) {
      updates.avatarTone = avatarTone;
    }
    if (whatsappPhone !== undefined) {
      updates.whatsappPhone = normalizeWhatsappDigits(whatsappPhone).slice(0, 24);
    }
    if (password && password.length >= 6) {
      updates.passwordHash = await bcrypt.hash(password, 10);
    }

    await user.update(updates);
    res.json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
};

const updateMemberRole = async (req, res, next) => {
  try {
    if (!hasRole(req.user, 'Administrator')) {
      return res.status(403).json({
        message: 'Only administrators can update team permissions.',
      });
    }
    const memberId = Number(req.params.id);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(404).json({ message: 'Member not found.' });
    }

    const { role, additionalRole, whatsappPhone } = req.body;
    if (!SUPPORTED_ROLES.includes(role)) {
      return res.status(400).json({ message: 'Invalid role.' });
    }
    const displayRole = getDisplayRole(role);

    const user = await User.findByPk(memberId);
    if (!user) {
      return res.status(404).json({ message: 'Member not found.' });
    }

    let nextAdditionalRole = user.additionalRole || null;
    if (additionalRole !== undefined) {
      if (additionalRole === null || additionalRole === '') {
        nextAdditionalRole = null;
      } else if (!SUPPORTED_ROLES.includes(additionalRole)) {
        return res.status(400).json({ message: 'Invalid additional role.' });
      } else {
        nextAdditionalRole = additionalRole;
      }
    }

    if (nextAdditionalRole && nextAdditionalRole === role) {
      return res.status(400).json({
        message: 'Primary role and additional role cannot be the same.',
      });
    }

    const roleUpdates = {
      role,
      additionalRole: nextAdditionalRole,
      displayRole,
    };
    if (whatsappPhone !== undefined) {
      roleUpdates.whatsappPhone = normalizeWhatsappDigits(whatsappPhone).slice(0, 24);
    }
    await user.update(roleUpdates);
    await emitTeamMemberEvent({
      action: 'role_updated',
      targetUser: user,
      actor: req.user,
    });
    res.json({ user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getUsers,
  getTeamOverview,
  inviteMember,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  updateMyProfile,
  updateMemberRole,
};
