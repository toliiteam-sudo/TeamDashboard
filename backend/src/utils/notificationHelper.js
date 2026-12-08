const { Notification, WorkspaceSettings, User } = require('../models/sql');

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

/**
 * Creates deduplicated notifications for target user IDs.
 * Does NOT exclude the acting user unless excludeUserId is explicitly provided.
 */
async function notifyUsers({
  userIds,
  excludeUserId = null,
  actorId = null,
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

  await Notification.bulkCreate(
    uniqueIds.map((uid) => ({
      userId: uid,
      actorId: actorId ? Number(actorId) : null,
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
 * Notifies all active team members (including the actor) with deduplication:
 * strictly one notification per recipient per event.
 */
async function notifyTeam({
  actorId = null,
  category,
  title,
  message,
  subLabel = '',
  ticketCode = '',
  actionUrl = '',
  displayTime = formatTimeLabel(new Date()),
  transaction = null,
}) {
  const activeUsers = await User.findAll({
    where: { isActive: true },
    attributes: ['id'],
    transaction,
  });
  await notifyUsers({
    userIds: activeUsers.map((u) => u.id),
    actorId,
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
 * Notifies all active team members for a comment/mention event:
 * mentioned users receive a 'Mention' notification, everyone else receives 'Comment'.
 * Strictly one notification per recipient per event.
 */
async function notifyTeamWithMentions({
  actorId = null,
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
  const activeUsers = await User.findAll({
    where: { isActive: true },
    attributes: ['id'],
    transaction,
  });
  const mentionSet = new Set(
    (mentionedUserIds || []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
  );
  const allIds = [...new Set(activeUsers.map((u) => Number(u.id)))];
  if (allIds.length === 0) return;

  const targetIds = sendDefaultComments
    ? allIds
    : allIds.filter((uid) => mentionSet.has(uid));

  if (targetIds.length === 0) return;

  const rows = targetIds.map((uid) => {
    const isMentioned = mentionSet.has(uid);
    return {
      userId: uid,
      actorId: actorId ? Number(actorId) : null,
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
  notifyUsers,
  notifyTeam,
  notifyTeamWithMentions,
};
