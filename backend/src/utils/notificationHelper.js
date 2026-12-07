const { Notification, WorkspaceSettings } = require('../models/sql');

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
 * Creates deduplicated notifications for target user IDs, excluding the acting user.
 */
async function notifyUsers({
  userIds,
  excludeUserId,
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
        .filter((id) => Number.isInteger(id) && id > 0 && id !== Number(excludeUserId))
    ),
  ];

  if (uniqueIds.length === 0) return;

  await Notification.bulkCreate(
    uniqueIds.map((uid) => ({
      userId: uid,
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

module.exports = {
  formatTimeLabel,
  getWorkspacePreferences,
  notifyUsers,
};
