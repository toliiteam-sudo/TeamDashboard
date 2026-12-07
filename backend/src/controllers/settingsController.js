const { WorkspaceSettings } = require('../models/sql');
const { serializeSettings } = require('../utils/sqlSerializers');
const { hasRole } = require('../utils/rolePermissions');

const getSettings = async (_req, res, next) => {
  try {
    let settings = await WorkspaceSettings.findOne({ where: { settingKey: 'default' } });
    if (!settings) {
      settings = await WorkspaceSettings.create({ settingKey: 'default' });
    }
    res.json({ settings: serializeSettings(settings) });
  } catch (err) {
    next(err);
  }
};

const updateSettings = async (req, res, next) => {
  try {
    if (!hasRole(req.user, 'Administrator')) {
      return res.status(403).json({
        message: 'Only workspace administrators can update workspace settings.',
      });
    }

    const { workspaceName, defaultPriority, workspaceInformation, notificationPreferences } =
      req.body;

    let settings = await WorkspaceSettings.findOne({ where: { settingKey: 'default' } });
    if (!settings) {
      settings = await WorkspaceSettings.create({ settingKey: 'default' });
    }

    const updates = {};
    if (workspaceName !== undefined) updates.workspaceName = workspaceName;
    if (defaultPriority !== undefined) updates.defaultPriority = defaultPriority;
    if (workspaceInformation !== undefined) updates.workspaceInformation = workspaceInformation;
    if (notificationPreferences !== undefined) {
      if (notificationPreferences.assignment !== undefined) {
        updates.prefAssignment = Boolean(notificationPreferences.assignment);
      }
      if (notificationPreferences.comment !== undefined) {
        updates.prefComment = Boolean(notificationPreferences.comment);
      }
      if (notificationPreferences.deadline !== undefined) {
        updates.prefDeadline = Boolean(notificationPreferences.deadline);
      }
      if (notificationPreferences.release !== undefined) {
        updates.prefRelease = Boolean(notificationPreferences.release);
      }
    }

    await settings.update(updates);
    res.json({ settings: serializeSettings(settings) });
  } catch (err) {
    next(err);
  }
};

module.exports = { getSettings, updateSettings };
