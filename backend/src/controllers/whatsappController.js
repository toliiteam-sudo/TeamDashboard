const { WhatsappSettings, WhatsappOutbox } = require('../models/sql');
const whatsappService = require('../services/whatsappService');
const {
  getOrCreateWhatsappSettings,
  getOutboxSummary,
  retryOutboxItem,
} = require('../services/whatsappOutboxService');
const { authorizeProjectForRecord } = require('../middleware/projectContext');
const { isGlobalAdmin } = require('../utils/rolePermissions');
const { getDashboardBaseUrl } = require('../utils/whatsappMessageFormatter');

function serializeWhatsappSettings(settings) {
  return {
    projectId: settings.projectId ?? null,
    isEnabled: Boolean(settings.isEnabled),
    selectedGroupJid: settings.selectedGroupJid || '',
    selectedGroupName: settings.selectedGroupName || '',
    testVerifiedAt: settings.testVerifiedAt || null,
    eventPreferences: {
      created: Boolean(settings.notifyCreated),
      status: Boolean(settings.notifyStatus),
      assigned: Boolean(settings.notifyAssigned),
      updated: Boolean(settings.notifyUpdated),
      comments: Boolean(settings.notifyComments),
      attachments: Boolean(settings.notifyAttachments),
      links: Boolean(settings.notifyLinks),
      deleted: Boolean(settings.notifyDeleted),
      releases: Boolean(settings.notifyReleases),
      releaseArchived: Boolean(settings.notifyReleaseArchived),
      teamChanges: Boolean(settings.notifyTeamChanges),
    },
    persistedConnection: {
      status: settings.connectionStatus || 'disconnected',
      phone: settings.connectedPhone || '',
      name: settings.connectedName || '',
      lastConnectedAt: settings.lastConnectedAt || null,
      lastError: settings.lastError || '',
    },
  };
}

const getWhatsappStatus = async (req, res, next) => {
  try {
    const projectId = req.project.id;
    const [settings, outbox] = await Promise.all([
      getOrCreateWhatsappSettings(projectId),
      getOutboxSummary(25, projectId),
    ]);
    const runtime = whatsappService.getRuntimeStatus();
    res.json({
      runtime,
      settings: serializeWhatsappSettings(settings),
      outbox,
    });
  } catch (err) {
    next(err);
  }
};

const connectWhatsapp = async (_req, res, next) => {
  try {
    const runtime = await whatsappService.connect();
    const settings = await getOrCreateWhatsappSettings();
    res.json({
      runtime,
      settings: serializeWhatsappSettings(settings),
    });
  } catch (err) {
    next(err);
  }
};

const disconnectWhatsapp = async (_req, res, next) => {
  try {
    const runtime = await whatsappService.disconnect({ clearAuth: true });
    await WhatsappSettings.update(
      {
        isEnabled: false,
        connectionStatus: 'disconnected',
        connectedPhone: '',
        connectedName: '',
        lastError: '',
      },
      { where: {} }
    );
    const settings = await getOrCreateWhatsappSettings();
    res.json({
      runtime,
      settings: serializeWhatsappSettings(settings),
      message: 'WhatsApp account disconnected and session cleared.',
    });
  } catch (err) {
    next(err);
  }
};

const listWhatsappGroups = async (_req, res, next) => {
  try {
    const groups = await whatsappService.listGroups();
    res.json({ groups });
  } catch (err) {
    next(err);
  }
};

const updateWhatsappConfig = async (req, res, next) => {
  try {
    const {
      isEnabled,
      selectedGroupJid,
      selectedGroupName,
      eventPreferences,
    } = req.body || {};

    const settings = await getOrCreateWhatsappSettings(req.project.id);
    const updates = {};

    const nextGroupJid =
      selectedGroupJid !== undefined
        ? String(selectedGroupJid || '').trim()
        : settings.selectedGroupJid || '';

    if (nextGroupJid && !nextGroupJid.endsWith('@g.us')) {
      return res.status(400).json({
        message: 'Selected WhatsApp group JID must end with @g.us.',
      });
    }

    const groupChanged =
      selectedGroupJid !== undefined &&
      nextGroupJid !== (settings.selectedGroupJid || '');

    if (selectedGroupJid !== undefined) {
      updates.selectedGroupJid = nextGroupJid;
      if (groupChanged) {
        // Require a fresh test message verification whenever target group changes
        updates.testVerifiedAt = null;
        updates.isEnabled = false;
      }
    }

    if (selectedGroupName !== undefined) {
      updates.selectedGroupName = String(selectedGroupName || '').trim().slice(0, 255);
    }

    if (eventPreferences && typeof eventPreferences === 'object') {
      const mapping = {
        created: 'notifyCreated',
        status: 'notifyStatus',
        assigned: 'notifyAssigned',
        updated: 'notifyUpdated',
        comments: 'notifyComments',
        attachments: 'notifyAttachments',
        links: 'notifyLinks',
        deleted: 'notifyDeleted',
        releases: 'notifyReleases',
        releaseArchived: 'notifyReleaseArchived',
        teamChanges: 'notifyTeamChanges',
      };
      for (const [key, field] of Object.entries(mapping)) {
        if (eventPreferences[key] !== undefined) {
          updates[field] = Boolean(eventPreferences[key]);
        }
      }
    }

    if (isEnabled !== undefined) {
      const wantEnable = Boolean(isEnabled);
      if (wantEnable) {
        const effectiveVerifiedAt = groupChanged ? null : settings.testVerifiedAt;
        if (!nextGroupJid) {
          return res.status(400).json({
            message: 'Select a target WhatsApp group before enabling automatic notifications.',
          });
        }
        if (!effectiveVerifiedAt) {
          return res.status(400).json({
            message:
              'Send and verify a Test Message to the selected group before enabling automatic notifications.',
          });
        }
      }
      updates.isEnabled = wantEnable;
    }

    await settings.update(updates);
    res.json({
      settings: serializeWhatsappSettings(settings),
      runtime: whatsappService.getRuntimeStatus(),
    });
  } catch (err) {
    next(err);
  }
};

const sendTestWhatsappMessage = async (req, res, next) => {
  try {
    const settings = await getOrCreateWhatsappSettings(req.project.id);
    const requestedJid = req.body?.groupJid
      ? String(req.body.groupJid).trim()
      : settings.selectedGroupJid;
    const requestedName = req.body?.groupName
      ? String(req.body.groupName).trim()
      : settings.selectedGroupName;

    if (!requestedJid || !requestedJid.endsWith('@g.us')) {
      return res.status(400).json({
        message: 'Select and save a valid WhatsApp group before sending a test message.',
      });
    }

    const runtime = whatsappService.getRuntimeStatus();
    if (!runtime.isConnected) {
      return res.status(400).json({
        message: 'WhatsApp is not connected. Scan the QR code first.',
      });
    }

    const displayGroup = requestedName || requestedJid;
    const customNote = req.body?.message ? String(req.body.message).trim() : '';
    const testText =
      customNote ||
      [
        `✅ *${req.project.projectKey} WHATSAPP AUTOMATION TEST*`,
        '',
        `*Target Group:* ${displayGroup}`,
        `*Triggered By:* ${req.user.name}`,
        '*Status:* Connection verified.',
        '',
        'Automatic dashboard notifications stay paused until you enable them in Admin Settings.',
        '',
        '🔗 *Open Dashboard Settings:*',
        `${getDashboardBaseUrl()}/settings`,
      ].join('\n');

    const waMessageId = await whatsappService.sendGroupMessage(requestedJid, testText);
    const verifiedAt = new Date();
    await settings.update({
      selectedGroupJid: requestedJid,
      selectedGroupName: requestedName || settings.selectedGroupName || '',
      testVerifiedAt: verifiedAt,
    });

    res.json({
      message: `Test message sent to ${displayGroup}.`,
      waMessageId,
      testVerifiedAt: verifiedAt,
      settings: serializeWhatsappSettings(settings),
    });
  } catch (err) {
    next(err);
  }
};

const retryFailedOutboxItem = async (req, res, next) => {
  try {
    const itemId = Number(req.params.id);
    if (!Number.isInteger(itemId) || itemId <= 0) {
      return res.status(404).json({ message: 'Outbox item not found.' });
    }

    const existingItem = await WhatsappOutbox.findByPk(itemId);
    if (!existingItem) {
      return res.status(404).json({ message: 'Outbox item not found.' });
    }

    if (existingItem.projectId) {
      const { capabilities } = await authorizeProjectForRecord(req, existingItem.projectId, {
        requireActive: true,
      });
      if (!capabilities.canManageMembers) {
        return res.status(403).json({
          message: 'Project Admin or Global Administrator role required to retry outbox items.',
        });
      }
    } else if (!isGlobalAdmin(req.user)) {
      return res.status(403).json({
        message: 'Only Global Administrators can retry workspace-level outbox items.',
      });
    }

    const updated = await retryOutboxItem(itemId, existingItem.projectId);
    if (!updated) {
      return res.status(404).json({ message: 'Outbox item not found.' });
    }
    res.json({ message: 'Notification queued for retry.', outboxItemId: updated.id });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getWhatsappStatus,
  connectWhatsapp,
  disconnectWhatsapp,
  listWhatsappGroups,
  updateWhatsappConfig,
  sendTestWhatsappMessage,
  retryFailedOutboxItem,
};
