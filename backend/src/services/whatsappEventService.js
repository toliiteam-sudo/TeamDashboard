const { WorkspaceSettings, Project } = require('../models/sql');
const { enqueueWhatsappEvent } = require('../services/whatsappOutboxService');
const {
  stripHtmlToText,
  formatDateOnly,
  formatTicketCreated,
  formatTicketPublished,
  formatTicketStatusUpdated,
  formatTicketReassigned,
  formatTicketUpdated,
  formatCommentAdded,
  formatAttachmentsAdded,
  formatTicketLinkChanged,
  formatTicketDeleted,
  formatReleasePublished,
  formatReleaseArchived,
  formatTeamMemberChanged,
} = require('../utils/whatsappMessageFormatter');

async function getWorkspaceTitle(projectId = null) {
  try {
    if (projectId) {
      const proj = await Project.findByPk(projectId, { attributes: ['name', 'projectKey'] });
      if (proj && proj.projectKey !== 'TOLII') {
        return proj.name;
      }
    }
    const ws = await WorkspaceSettings.findOne({
      where: { settingKey: 'default' },
      attributes: ['workspaceName'],
    });
    return ws?.workspaceName || 'Tolii';
  } catch {
    return 'Tolii';
  }
}

function getAssigneeUsersFromTicket(populated) {
  const links = Array.isArray(populated?.assigneeLinks) ? populated.assigneeLinks : [];
  if (links.length > 0) {
    return [...links]
      .sort((a, b) => Number(a.position || 0) - Number(b.position || 0))
      .map((l) => l.user)
      .filter(Boolean)
      .map((u) => ({
        id: u.id,
        name: u.name,
        whatsappPhone: u.whatsappPhone || '',
      }));
  }
  const users = Array.isArray(populated?.assignees) ? populated.assignees : [];
  return users
    .filter(Boolean)
    .map((u) => ({
      id: u.id,
      name: u.name,
      whatsappPhone: u.whatsappPhone || '',
    }));
}

async function emitTicketCreatedEvent({ populated, actor, attachmentCount = 0 }) {
  if (!populated || populated.isDraft || populated.status === 'DRAFT') return null;
  const workspaceName = await getWorkspaceTitle(populated.projectId);
  const assignees = getAssigneeUsersFromTicket(populated);
  const { text, mentions } = formatTicketCreated({
    ticket: populated,
    actorName: actor.name,
    assignees,
    parentTicket: populated.parent || null,
    attachmentCount,
    workspaceName,
  });

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: `ticket_created:${populated.id}`,
    eventType: 'TICKET_CREATED',
    toggleKey: 'notifyCreated',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `created:${populated.ticketId}`,
    messageText: text,
    mentions,
  });
}

async function emitTicketStatusEvent({
  populated,
  previousStatus,
  nextStatus,
  historyId,
  actor,
  idempotencyToken = '',
}) {
  if (!populated || !previousStatus || !nextStatus || previousStatus === nextStatus) {
    return null;
  }
  if (nextStatus === 'DRAFT') {
    return null;
  }

  const workspaceName = await getWorkspaceTitle(populated.projectId);
  const assignees = getAssigneeUsersFromTicket(populated);

  if (previousStatus === 'DRAFT') {
    const { text, mentions } = formatTicketPublished({
      ticket: populated,
      actorName: actor.name,
      assignees,
      parentTicket: populated.parent || null,
      workspaceName,
    });

    return enqueueWhatsappEvent({
      projectId: populated.projectId || null,
      eventKey: idempotencyToken
        ? `ticket_published:${populated.id}:${idempotencyToken}`
        : `ticket_published:${populated.id}:${historyId}`,
      eventType: 'TICKET_PUBLISHED',
      toggleKey: 'notifyCreated',
      ticketId: populated.id,
      ticketCode: populated.ticketId,
      actorId: actor.id,
      dedupeSummary: `published:${populated.id}:${nextStatus}`,
      messageText: text,
      mentions,
    });
  }

  const { text, mentions } = formatTicketStatusUpdated({
    ticket: populated,
    previousStatus,
    nextStatus,
    actorName: actor.name,
    assignees,
    workspaceName,
  });

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: idempotencyToken
      ? `status:${populated.id}:${previousStatus}->${nextStatus}:${idempotencyToken}`
      : `status:${populated.id}:${historyId}`,
    eventType: 'TICKET_STATUS_UPDATED',
    toggleKey: 'notifyStatus',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `status:${previousStatus}->${nextStatus}`,
    messageText: text,
    mentions,
  });
}

async function emitTicketReassignedEvent({
  populated,
  previousUsers = [],
  newUsers = [],
  historyId,
  actor,
  idempotencyToken = '',
}) {
  if (!populated || populated.isDraft || populated.status === 'DRAFT') return null;

  const { text, mentions } = formatTicketReassigned({
    ticket: populated,
    previousUsers,
    newUsers,
    actorName: actor.name,
  });

  const prevNames = previousUsers.map((u) => (typeof u === 'string' ? u : u?.name)).filter(Boolean);
  const nextNames = newUsers.map((u) => (typeof u === 'string' ? u : u?.name)).filter(Boolean);

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: idempotencyToken
      ? `assigned:${populated.id}:${idempotencyToken}`
      : `assigned:${populated.id}:${historyId}`,
    eventType: 'TICKET_REASSIGNED',
    toggleKey: 'notifyAssigned',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `assigned:${prevNames.join(',')}->${nextNames.join(',')}`,
    messageText: text,
    mentions,
  });
}

async function emitTicketUpdatedEvent({
  populated,
  changedFields = [],
  historyId,
  actor,
  idempotencyToken = '',
}) {
  if (!populated || populated.isDraft || populated.status === 'DRAFT') return null;
  if (!Array.isArray(changedFields) || changedFields.length === 0) return null;

  const { text, mentions } = formatTicketUpdated({
    ticket: populated,
    actorName: actor.name,
    changedFields,
  });

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: idempotencyToken
      ? `updated:${populated.id}:${idempotencyToken}`
      : `updated:${populated.id}:${historyId}`,
    eventType: 'TICKET_UPDATED',
    toggleKey: 'notifyUpdated',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `updated:${changedFields.join('|')}`,
    messageText: text,
    mentions,
  });
}

async function emitCommentAddedEvent({
  populated,
  commentId,
  commentText,
  mentionedUsers = [],
  attachmentCount = 0,
  actor,
}) {
  if (!populated || populated.isDraft || populated.status === 'DRAFT') return null;
  const { text, mentions } = formatCommentAdded({
    ticket: populated,
    actorName: actor.name,
    commentText,
    mentionedUsers,
    attachmentCount,
  });

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: `comment:${commentId}`,
    eventType: 'COMMENT_ADDED',
    toggleKey: 'notifyComments',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `comment:${commentId}`,
    messageText: text,
    mentions,
  });
}

async function emitAttachmentsAddedEvent({ populated, firstAttachmentId, files = [], actor }) {
  if (!populated || populated.isDraft || populated.status === 'DRAFT') return null;
  if (!firstAttachmentId || files.length === 0) return null;

  const messageText = formatAttachmentsAdded({
    ticket: populated,
    actorName: actor.name,
    files,
  });

  return enqueueWhatsappEvent({
    projectId: populated.projectId || null,
    eventKey: `attachments:${populated.id}:${firstAttachmentId}`,
    eventType: 'ATTACHMENTS_ADDED',
    toggleKey: 'notifyAttachments',
    ticketId: populated.id,
    ticketCode: populated.ticketId,
    actorId: actor.id,
    dedupeSummary: `attachments:${firstAttachmentId}`,
    messageText,
  });
}

async function emitTicketLinkEvent({
  action,
  linkId,
  sourceTicket,
  targetTicket,
  linkType,
  actor,
}) {
  if (!sourceTicket || !targetTicket) return null;
  if (
    sourceTicket.isDraft ||
    sourceTicket.status === 'DRAFT' ||
    targetTicket.isDraft ||
    targetTicket.status === 'DRAFT'
  ) {
    return null;
  }

  const messageText = formatTicketLinkChanged({
    action,
    sourceTicket,
    targetTicket,
    linkType,
    actorName: actor.name,
  });

  return enqueueWhatsappEvent({
    projectId: sourceTicket.projectId || null,
    eventKey: `link_${action}:${linkId}`,
    eventType: action === 'added' ? 'TICKET_LINK_ADDED' : 'TICKET_LINK_REMOVED',
    toggleKey: 'notifyLinks',
    ticketId: sourceTicket.id,
    ticketCode: sourceTicket.ticketId,
    actorId: actor.id,
    dedupeSummary: `link_${action}:${linkId}`,
    messageText,
  });
}

async function emitTicketDeletedEvent({
  projectId = null,
  ticketDbId,
  ticketCode,
  ticketType,
  title,
  moduleName,
  actor,
}) {
  const messageText = formatTicketDeleted({
    ticketCode,
    ticketType,
    title,
    moduleName,
    actorName: actor.name,
  });

  return enqueueWhatsappEvent({
    projectId,
    eventKey: `ticket_deleted:${ticketDbId}`,
    eventType: 'TICKET_DELETED',
    toggleKey: 'notifyDeleted',
    ticketId: ticketDbId,
    ticketCode,
    actorId: actor.id,
    dedupeSummary: `deleted:${ticketDbId}`,
    messageText,
  });
}

async function emitReleasePublishedEvent({ release, linkedTicketCodes = [], actor }) {
  if (!release) return null;
  const messageText = formatReleasePublished({
    release,
    actorName: actor.name,
    linkedTicketCodes,
  });

  return enqueueWhatsappEvent({
    projectId: release.projectId || null,
    eventKey: `release_published:${release.id}`,
    eventType: 'RELEASE_PUBLISHED',
    toggleKey: 'notifyReleases',
    ticketId: null,
    ticketCode: `Build ${release.buildNumber}`,
    actorId: actor.id,
    dedupeSummary: `release_published:${release.id}`,
    messageText,
  });
}

async function emitReleaseArchivedEvent({ release, actor }) {
  if (!release) return null;
  const messageText = formatReleaseArchived({
    release,
    actorName: actor.name,
  });

  return enqueueWhatsappEvent({
    projectId: release.projectId || null,
    eventKey: `release_archived:${release.id}:${Math.floor(Date.now() / 5000)}`,
    eventType: 'RELEASE_ARCHIVED',
    toggleKey: 'notifyReleaseArchived',
    ticketId: null,
    ticketCode: `Build ${release.buildNumber}`,
    actorId: actor.id,
    dedupeSummary: `release_archived:${release.id}`,
    messageText,
  });
}

async function emitTeamMemberEvent({ action, targetUser, actor }) {
  if (!targetUser) return null;
  const messageText = formatTeamMemberChanged({
    action,
    targetUser,
    actorName: actor.name,
  });

  const roleSignature = `${targetUser.role}|${targetUser.additionalRole || ''}`;
  return enqueueWhatsappEvent({
    eventKey:
      action === 'invited'
        ? `team_invited:${targetUser.id}`
        : `team_role:${targetUser.id}:${roleSignature}:${Math.floor(Date.now() / 5000)}`,
    eventType: action === 'invited' ? 'TEAM_MEMBER_INVITED' : 'TEAM_ROLE_UPDATED',
    toggleKey: 'notifyTeamChanges',
    ticketId: null,
    ticketCode: '',
    actorId: actor.id,
    dedupeSummary: `team_${action}:${targetUser.id}:${roleSignature}`,
    messageText,
  });
}

function computeTicketFieldDiffs(
  beforeTicket,
  afterTicket,
  { beforeParentCode = '', afterParentCode = '' } = {}
) {
  const changes = [];

  if (String(beforeTicket.title || '').trim() !== String(afterTicket.title || '').trim()) {
    changes.push(`Title: "${beforeTicket.title}" -> "${afterTicket.title}"`);
  }
  if (beforeTicket.type !== afterTicket.type) {
    changes.push(`Type: ${beforeTicket.type} -> ${afterTicket.type}`);
  }
  if (beforeTicket.priority !== afterTicket.priority) {
    changes.push(`Priority: ${beforeTicket.priority} -> ${afterTicket.priority}`);
  }
  if (beforeTicket.module !== afterTicket.module) {
    changes.push(`Module: ${beforeTicket.module} -> ${afterTicket.module}`);
  }

  const prevDate = formatDateOnly(beforeTicket.deadline);
  const nextDate = formatDateOnly(afterTicket.deadline);
  if (prevDate !== nextDate) {
    changes.push(`Due Date: ${prevDate} -> ${nextDate}`);
  }

  const prevDesc = stripHtmlToText(beforeTicket.description);
  const nextDesc = stripHtmlToText(afterTicket.description);
  if (prevDesc !== nextDesc) {
    changes.push('Description updated');
  }

  if (Number(beforeTicket.parentId || 0) !== Number(afterTicket.parentId || 0)) {
    changes.push(`Parent: ${beforeParentCode || 'None'} -> ${afterParentCode || 'None'}`);
  }

  const qaFields = [
    ['expectedBehaviour', 'Expected behaviour'],
    ['actualBehaviour', 'Actual behaviour'],
    ['stepsToReproduce', 'Steps to reproduce'],
    ['device', 'Device'],
    ['operatingSystem', 'OS'],
    ['appVersion', 'App version'],
  ];
  for (const [key, label] of qaFields) {
    if (String(beforeTicket[key] || '').trim() !== String(afterTicket[key] || '').trim()) {
      changes.push(`${label} updated`);
    }
  }

  return changes;
}

module.exports = {
  getAssigneeUsersFromTicket,
  computeTicketFieldDiffs,
  emitTicketCreatedEvent,
  emitTicketStatusEvent,
  emitTicketReassignedEvent,
  emitTicketUpdatedEvent,
  emitCommentAddedEvent,
  emitAttachmentsAddedEvent,
  emitTicketLinkEvent,
  emitTicketDeletedEvent,
  emitReleasePublishedEvent,
  emitReleaseArchivedEvent,
  emitTeamMemberEvent,
};
