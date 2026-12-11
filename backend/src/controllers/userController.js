const crypto = require('crypto');
const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const {
  User,
  Ticket,
  TicketAssignee,
  Notification,
} = require('../models/sql');
const {
  serializeUser,
  serializeTicket,
  serializeNotification,
} = require('../utils/sqlSerializers');
const { buildMemberWorkload } = require('../utils/workloadStats');
const { SUPPORTED_ROLES, hasRole } = require('../utils/rolePermissions');
const { emitTeamMemberEvent } = require('../services/whatsappEventService');
const { normalizeWhatsappDigits } = require('../utils/whatsappMessageFormatter');

const getUsers = async (_req, res, next) => {
  try {
    const users = await User.findAll({
      where: { isActive: true },
      order: [['id', 'ASC']],
    });
    res.json({ users: users.map(serializeUser) });
  } catch (err) {
    next(err);
  }
};

const getTeamOverview = async (_req, res, next) => {
  try {
    const referenceNow = new Date();
    referenceNow.setUTCHours(0, 0, 0, 0);
    const [usersRaw, ticketsRaw] = await Promise.all([
      User.findAll({
        where: { isActive: true },
        order: [['id', 'ASC']],
      }),
      Ticket.findAll({
        where: { status: { [Op.ne]: 'DRAFT' } },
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

    const users = usersRaw.map(serializeUser);
    const tickets = ticketsRaw.map(serializeTicket);
    const { members, distinctTickets, summary } = buildMemberWorkload(
      users,
      tickets,
      referenceNow
    );

    res.json({
      members,
      totalTickets: summary.totalTickets,
      summary,
      tickets: distinctTickets,
    });
  } catch (err) {
    next(err);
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
    const [notifications, unreadCount] = await Promise.all([
      Notification.findAll({
        where: { userId: req.user.id },
        order: [['createdAt', 'DESC']],
        limit: 50,
      }),
      Notification.count({
        where: { userId: req.user.id, read: false },
      }),
    ]);
    const serialized = notifications.map(serializeNotification);
    res.json({ notifications: serialized, unreadCount });
  } catch (err) {
    next(err);
  }
};

const markNotificationRead = async (req, res, next) => {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    const notification = await Notification.findOne({
      where: { id: notifId, userId: req.user.id },
    });
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found.' });
    }

    await notification.update({ read: true });
    res.json({ notification: serializeNotification(notification) });
  } catch (err) {
    next(err);
  }
};

const markAllNotificationsRead = async (req, res, next) => {
  try {
    await Notification.update(
      { read: true },
      { where: { userId: req.user.id, read: false } }
    );
    res.json({ message: 'All notifications marked as read.' });
  } catch (err) {
    next(err);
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
