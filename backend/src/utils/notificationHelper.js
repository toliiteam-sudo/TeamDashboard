const { Op } = require('sequelize');
const { Notification, WorkspaceSettings, User, ProjectMember } = require('../models/sql');

const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';

const formatTimeLabel = (date = new Date()) =>
  date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: APP_TIMEZONE,
  }) +
  ', ' +
  date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: APP_TIMEZONE,
  });

async function getWorkspacePreferences(transaction = null) {
  const settings = await WorkspaceSettings.findOne({
    where: { settingKey: 'default' },
    transaction,
  });
  return {
    prefAssignment: settings ? Boolean(settings.prefAssignment) : true,
    prefComment: settings ? Boolean(settings.prefComment) : true,
    prefDeadline: settings ? Boolean(settings.prefDeadline) : false,
    prefRelease: settings ? Boolean(settings.prefRelease) : true,
  };
}

async function getProjectRecipientIds(projectId = null, transaction = null) {
  const numericProjectId = projectId ? Number(projectId) : null;
  if (!numericProjectId) {
    const activeUsers = await User.findAll({
      where: { isActive: true },
      attributes: ['id'],
      transaction,
    });
    return activeUsers.map((u) => Number(u.id));
  }

  const [memberships, globalAdmins] = await Promise.all([
    ProjectMember.findAll({
      where: { projectId: numericProjectId },
      include: [
        {
          model: User,
          as: 'user',
          where: { isActive: true },
          attributes: ['id'],
        },
      ],
      transaction,
    }),
    User.findAll({
      where: {
        isActive: true,
        [Op.or]: [{ role: 'Administrator' }, { additionalRole: 'Administrator' }],
      },
      attributes: ['id'],
      transaction,
    }),
  ]);

  const ids = new Set();
  memberships.forEach((m) => {
    if (m.user?.id) ids.add(Number(m.user.id));
  });
  globalAdmins.forEach((u) => ids.add(Number(u.id)));
  return Array.from(ids);
}

/**
 * Creates deduplicated notifications for target user IDs.
 * Does NOT exclude the acting user unless excludeUserId is explicitly provided.
 */
async function notifyUsers({
  userIds,
  excludeUserId = null,
  actorId = null,
  projectId = null,
  category,
  title,
  message,
  subLabel = '',
  ticketCode = '',
  actionUrl = '',
  displayTime = formatTimeLabel(new Date()),
  transaction = null,
}) {
  const uniqueIds = [
    ...new Set(
      (userIds || [])
        .map((id) => Number(id))
        .filter(
          (id) =>
            Number.isInteger(id) &&
            id > 0 &&
            (excludeUserId === null || id !== Number(excludeUserId))
        )
    ),
  ];

  if (uniqueIds.length === 0) return;

  const normalizedProjectId = projectId ? Number(projectId) : null;

  await Notification.bulkCreate(
    uniqueIds.map((uid) => ({
      userId: uid,
      actorId: actorId ? Number(actorId) : null,
      projectId: normalizedProjectId,
      category,
      title,
      message,
      subLabel,
      ticketCode,
      actionUrl,
      displayTime,
      read: false,
    })),
    { transaction }
  );
}

/**
 * Notifies all active project members (plus Global Administrators when projectId is set),
 * with deduplication: strictly one notification per recipient per event.
 */
async function notifyTeam({
  actorId = null,
  projectId = null,
  category,
  title,
  message,
  subLabel = '',
  ticketCode = '',
  actionUrl = '',
  displayTime = formatTimeLabel(new Date()),
  transaction = null,
}) {
  const recipientIds = await getProjectRecipientIds(projectId, transaction);
  await notifyUsers({
    userIds: recipientIds,
    actorId,
    projectId,
    category,
    title,
    message,
    subLabel,
    ticketCode,
    actionUrl,
    displayTime,
    transaction,
  });
}

/**
 * Notifies all active project members for a comment/mention event:
 * mentioned users receive a 'Mention' notification, everyone else receives 'Comment'.
 * Strictly one notification per recipient per event.
 */
async function notifyTeamWithMentions({
  actorId = null,
  projectId = null,
  mentionedUserIds = [],
  mentionTitle,
  mentionMessage,
  defaultCategory = 'Comment',
  defaultTitle,
  defaultMessage,
  sendDefaultComments = true,
  subLabel = '',
  ticketCode = '',
  actionUrl = '',
  displayTime = formatTimeLabel(new Date()),
  transaction = null,
}) {
  const recipientIds = await getProjectRecipientIds(projectId, transaction);
  const mentionSet = new Set(
    (mentionedUserIds || []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
  );
  const allowedRecipientSet = new Set(recipientIds);
  const allIds = [...allowedRecipientSet];
  if (allIds.length === 0) return;

  const targetIds = sendDefaultComments
    ? allIds
    : allIds.filter((uid) => mentionSet.has(uid));

  if (targetIds.length === 0) return;

  const normalizedProjectId = projectId ? Number(projectId) : null;

  const rows = targetIds.map((uid) => {
    const isMentioned = mentionSet.has(uid);
    return {
      userId: uid,
      actorId: actorId ? Number(actorId) : null,
      projectId: normalizedProjectId,
      category: isMentioned ? 'Mention' : defaultCategory,
      title: isMentioned ? mentionTitle : defaultTitle,
      message: isMentioned ? mentionMessage : defaultMessage,
      subLabel,
      ticketCode,
      actionUrl,
      displayTime,
      read: false,
    };
  });

  await Notification.bulkCreate(rows, { transaction });
}

module.exports = {
  formatTimeLabel,
  getWorkspacePreferences,
  getProjectRecipientIds,
  notifyUsers,
  notifyTeam,
  notifyTeamWithMentions,
};
