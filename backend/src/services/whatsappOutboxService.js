const crypto = require('crypto');
const { Op } = require('sequelize');
const { WhatsappSettings, WhatsappOutbox, Project, Ticket } = require('../models/sql');
const whatsappService = require('./whatsappService');

const RETRY_DELAYS_MS = [15000, 60000, 300000, 900000, 1800000];
const DEDUPE_WINDOW_MS = 10000;
const POLL_INTERVAL_MS = 30000;

let isProcessing = false;
let rerunRequested = false;
let pollTimer = null;
let connectedUnsubscribe = null;

function getSendIntervalMs() {
  if (process.env.WHATSAPP_SEND_INTERVAL_MS !== undefined) {
    const parsed = Number(process.env.WHATSAPP_SEND_INTERVAL_MS);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return process.env.NODE_ENV === 'test' ? 0 : 900;
}

async function getOrCreateWhatsappSettings(projectId = null) {
  const numericProjectId = projectId ? Number(projectId) : null;
  if (!numericProjectId) {
    const [settings] = await WhatsappSettings.findOrCreate({
      where: { settingKey: 'default' },
      defaults: { settingKey: 'default' },
    });
    return settings;
  }

  let settings = await WhatsappSettings.findOne({
    where: { projectId: numericProjectId },
  });
  if (settings) return settings;

  const project = await Project.findByPk(numericProjectId, {
    attributes: ['id', 'projectKey'],
  });
  if (project && project.projectKey === 'TOLII') {
    const legacyDefault = await WhatsappSettings.findOne({
      where: { settingKey: 'default' },
    });
    if (legacyDefault) {
      if (legacyDefault.projectId == null) {
        await legacyDefault.update({ projectId: project.id });
      }
      return legacyDefault;
    }
  }

  const settingKey =
    project && project.projectKey === 'TOLII' ? 'default' : `project:${numericProjectId}`;
  const [created] = await WhatsappSettings.findOrCreate({
    where: { settingKey },
    defaults: { settingKey, projectId: numericProjectId, isEnabled: false },
  });
  if (created.projectId == null) {
    await created.update({ projectId: numericProjectId });
  }
  return created;
}

function buildDedupeHash({
  projectId = null,
  eventType,
  ticketId = null,
  actorId = null,
  summary = '',
}) {
  return crypto
    .createHash('sha256')
    .update(`${projectId || ''}|${eventType}|${ticketId || ''}|${actorId || ''}|${summary}`)
    .digest('hex');
}

function isAutomatedSendingAllowed(settings, toggleKey = null) {
  if (process.env.WHATSAPP_ENABLED === 'false') return false;
  if (!settings) return false;
  if (!settings.isEnabled) return false;
  if (!settings.selectedGroupJid || !String(settings.selectedGroupJid).endsWith('@g.us')) {
    return false;
  }
  if (!settings.testVerifiedAt) return false;
  if (toggleKey && settings[toggleKey] === false) return false;
  return true;
}

/**
 * Enqueues a WhatsApp group notification safely outside main HTTP/DB work.
 * Duplicate eventKey or rapid identical dedupeHash within 10s are suppressed.
 * Never throws back into callers so ticket/release flows cannot break.
 */
async function enqueueWhatsappEvent({
  projectId = null,
  eventKey,
  eventType,
  toggleKey = null,
  ticketId = null,
  ticketCode = '',
  actorId = null,
  dedupeSummary = '',
  messageText,
  mentions = [],
  trigger = true,
}) {
  try {
    if (!eventKey || !eventType || !messageText) return null;

    let resolvedProjectId = projectId ? Number(projectId) : null;

    if (ticketId) {
      const ticketRow = await Ticket.findByPk(ticketId, {
        attributes: ['id', 'projectId'],
      });
      if (ticketRow) {
        if (resolvedProjectId && Number(ticketRow.projectId) !== resolvedProjectId) {
          console.error(
            `[whatsappOutbox] Refusing enqueue: ticket #${ticketId} project (${ticketRow.projectId}) != event project (${resolvedProjectId})`
          );
          return null;
        }
        resolvedProjectId = Number(ticketRow.projectId);
      } else if (!resolvedProjectId) {
        return null;
      }
    }

    if (resolvedProjectId) {
      const project = await Project.findByPk(resolvedProjectId, {
        attributes: ['id', 'status'],
      });
      if (!project || project.status === 'Archived') {
        return null;
      }
    }

    const settings = await getOrCreateWhatsappSettings(resolvedProjectId);
    if (!isAutomatedSendingAllowed(settings, toggleKey)) {
      return null;
    }

    const dedupeHash = buildDedupeHash({
      projectId: resolvedProjectId,
      eventType,
      ticketId,
      actorId,
      summary: dedupeSummary || messageText.slice(0, 120),
    });

    const recentWindowStart = new Date(Date.now() - DEDUPE_WINDOW_MS);
    const recentDup = await WhatsappOutbox.findOne({
      where: {
        projectId: resolvedProjectId,
        dedupeHash,
        createdAt: { [Op.gte]: recentWindowStart },
        status: { [Op.in]: ['pending', 'processing', 'sent'] },
      },
      attributes: ['id'],
    });

    if (recentDup) {
      return null;
    }

    const cleanMentions = Array.isArray(mentions)
      ? [...new Set(mentions.map((j) => String(j || '').trim()).filter(Boolean))]
      : [];

    const row = await WhatsappOutbox.create({
      projectId: resolvedProjectId,
      eventKey: String(eventKey).slice(0, 191),
      dedupeHash,
      eventType,
      ticketId: ticketId || null,
      ticketCode: String(ticketCode || '').slice(0, 32),
      targetJid: settings.selectedGroupJid,
      messageText,
      mentionsJson: JSON.stringify(cleanMentions),
      status: 'pending',
      attempts: 0,
      maxAttempts: 5,
      nextRetryAt: null,
    });

    if (trigger && process.env.NODE_ENV !== 'test') {
      triggerOutboxProcessing();
    }

    return row;
  } catch (err) {
    if (err?.name === 'SequelizeUniqueConstraintError') {
      return null;
    }
    console.error(`[whatsappOutbox] Enqueue failed (${eventType}): ${err.message}`);
    return null;
  }
}

async function processNextOutboxItem() {
  const now = new Date();
  const item = await WhatsappOutbox.findOne({
    where: {
      status: 'pending',
      [Op.or]: [{ nextRetryAt: null }, { nextRetryAt: { [Op.lte]: now } }],
    },
    order: [['id', 'ASC']],
  });

  if (!item) return false;

  const [claimedCount] = await WhatsappOutbox.update(
    { status: 'processing' },
    { where: { id: item.id, status: 'pending' } }
  );
  if (claimedCount === 0) return true;

  try {
    let mentions = [];
    if (item.mentionsJson) {
      try {
        const parsed = JSON.parse(item.mentionsJson);
        if (Array.isArray(parsed)) mentions = parsed;
      } catch {
        mentions = [];
      }
    }
    const waMessageId = await whatsappService.sendGroupMessage(
      item.targetJid,
      item.messageText,
      mentions
    );
    await WhatsappOutbox.update(
      {
        status: 'sent',
        attempts: item.attempts + 1,
        sentAt: new Date(),
        waMessageId: waMessageId || '',
        lastError: '',
      },
      { where: { id: item.id } }
    );
  } catch (err) {
    const nextAttempts = item.attempts + 1;
    const exhausted = nextAttempts >= item.maxAttempts;
    const delayMs =
      RETRY_DELAYS_MS[Math.min(nextAttempts - 1, RETRY_DELAYS_MS.length - 1)];

    await WhatsappOutbox.update(
      {
        status: exhausted ? 'failed' : 'pending',
        attempts: nextAttempts,
        nextRetryAt: exhausted ? null : new Date(Date.now() + delayMs),
        lastError: String(err.message || 'Delivery failed').slice(0, 1000),
      },
      { where: { id: item.id } }
    );
    console.error(
      `[whatsappOutbox] Delivery error (outbox #${item.id}, attempt ${nextAttempts}/${item.maxAttempts}): ${err.message}`
    );

    if (!whatsappService.getRuntimeStatus().isConnected) {
      return false;
    }
  }

  return true;
}

async function processPendingOutbox() {
  if (process.env.WHATSAPP_ENABLED === 'false') return;
  if (!whatsappService.getRuntimeStatus().isConnected) return;

  if (isProcessing) {
    rerunRequested = true;
    return;
  }

  isProcessing = true;
  try {
    do {
      rerunRequested = false;
      let processedAny = true;
      while (processedAny && whatsappService.getRuntimeStatus().isConnected) {
        processedAny = await processNextOutboxItem();
        const pauseMs = getSendIntervalMs();
        if (processedAny && pauseMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, pauseMs));
        }
      }
    } while (rerunRequested && whatsappService.getRuntimeStatus().isConnected);
  } catch (err) {
    console.error(`[whatsappOutbox] Processor error: ${err.message}`);
  } finally {
    isProcessing = false;
  }
}

function triggerOutboxProcessing() {
  setImmediate(() => {
    processPendingOutbox().catch((err) => {
      console.error(`[whatsappOutbox] Trigger failed: ${err.message}`);
    });
  });
}

function startOutboxWorker() {
  if (process.env.WHATSAPP_ENABLED === 'false') return;
  if (!connectedUnsubscribe) {
    connectedUnsubscribe = whatsappService.onConnected(() => {
      triggerOutboxProcessing();
    });
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      processPendingOutbox().catch(() => {});
    }, POLL_INTERVAL_MS);
    if (typeof pollTimer.unref === 'function') {
      pollTimer.unref();
    }
  }
}

function stopOutboxWorker() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (connectedUnsubscribe) {
    connectedUnsubscribe();
    connectedUnsubscribe = null;
  }
}

async function retryOutboxItem(id, projectId = null) {
  const where = projectId ? { id, projectId: Number(projectId) } : { id };
  const item = await WhatsappOutbox.findOne({ where });
  if (!item) return null;
  await item.update({
    status: 'pending',
    attempts: 0,
    nextRetryAt: null,
    lastError: '',
  });
  triggerOutboxProcessing();
  return item;
}

async function getOutboxSummary(limit = 25, projectId = null) {
  const where = projectId ? { projectId: Number(projectId) } : {};
  const [countsRaw, recent] = await Promise.all([
    WhatsappOutbox.findAll({
      where,
      attributes: [
        'status',
        [WhatsappOutbox.sequelize.fn('COUNT', WhatsappOutbox.sequelize.col('id')), 'count'],
      ],
      group: ['status'],
      raw: true,
    }),
    WhatsappOutbox.findAll({
      where,
      order: [['id', 'DESC']],
      limit,
    }),
  ]);

  const stats = { pending: 0, processing: 0, sent: 0, failed: 0, skipped: 0 };
  for (const row of countsRaw) {
    stats[row.status] = Number(row.count || 0);
  }

  return {
    stats,
    recent: recent.map((r) => ({
      id: r.id,
      projectId: r.projectId ?? null,
      eventType: r.eventType,
      ticketCode: r.ticketCode,
      targetJid: r.targetJid,
      status: r.status,
      attempts: r.attempts,
      maxAttempts: r.maxAttempts,
      nextRetryAt: r.nextRetryAt,
      sentAt: r.sentAt,
      waMessageId: r.waMessageId,
      lastError: r.lastError,
      preview: String(r.messageText || '').slice(0, 140),
      createdAt: r.createdAt,
    })),
  };
}

module.exports = {
  getOrCreateWhatsappSettings,
  isAutomatedSendingAllowed,
  buildDedupeHash,
  enqueueWhatsappEvent,
  processPendingOutbox,
  triggerOutboxProcessing,
  startOutboxWorker,
  stopOutboxWorker,
  retryOutboxItem,
  getOutboxSummary,
};
