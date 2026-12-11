const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';
const DEFAULT_PUBLIC_URL = 'https://dashboard.tolii.in';

function isLocalhostUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(
    String(url || '').trim()
  );
}

function getDashboardBaseUrl() {
  const candidates = [process.env.APP_PUBLIC_URL, process.env.CLIENT_URL]
    .filter(Boolean)
    .flatMap((v) => String(v).split(','))
    .map((v) => v.trim().replace(/\/$/, ''))
    .filter(Boolean);

  const publicUrl = candidates.find((url) => /^https?:\/\//i.test(url) && !isLocalhostUrl(url));
  return publicUrl || DEFAULT_PUBLIC_URL;
}

function getTicketUrl(ticketCode) {
  return `${getDashboardBaseUrl()}/tickets/${encodeURIComponent(String(ticketCode || ''))}`;
}

function getReleaseUrl(releaseId) {
  return `${getDashboardBaseUrl()}/releases/${encodeURIComponent(String(releaseId || ''))}`;
}

function stripHtmlToText(input) {
  return String(input || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function truncateText(text, maxLen = 200) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trim()}...`;
}

function toWhatsappQuote(text) {
  return String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `> ${line}`)
    .join('\n');
}

function formatDateOnly(value) {
  if (!value) return 'None';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString().slice(0, 10);
}

function formatPriorityLabel(priority) {
  const p = String(priority || 'HIGH').toUpperCase();
  if (p === 'CRITICAL') return 'Critical';
  if (p === 'HIGH') return 'High';
  if (p === 'MEDIUM') return 'Medium';
  if (p === 'LOW') return 'Low';
  return p;
}

function normalizeWhatsappDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

/**
 * Formats user list as WhatsApp @mentions.
 * When a user has a WhatsApp phone number (e.g. 919876543210), outputs `@919876543210`
 * plus the matching `@s.whatsapp.net` JID so WhatsApp highlights and pings their phone.
 * Otherwise falls back to `@User Name`.
 */
function buildMentionUsers(users = [], { includeJids = true } = {}) {
  const list = Array.isArray(users) ? users : [];
  const tags = [];
  const mentions = [];

  for (const item of list) {
    if (!item) continue;
    if (typeof item === 'string') {
      const cleanName = item.trim();
      if (cleanName) tags.push(`@${cleanName}`);
      continue;
    }

    const name = String(item.name || '').trim();
    const digits = normalizeWhatsappDigits(item.whatsappPhone);
    if (includeJids && digits.length >= 8) {
      tags.push(`@${digits}`);
      mentions.push(`${digits}@s.whatsapp.net`);
    } else if (name) {
      tags.push(`@${name}`);
    }
  }

  return {
    text: tags.length > 0 ? tags.join(', ') : 'Unassigned',
    mentions: [...new Set(mentions)],
  };
}

function formatAssignees(users = []) {
  return buildMentionUsers(users, { includeJids: false }).text;
}

function appendLinkBlock(lines, url, label = 'Open in Tolii') {
  lines.push('');
  lines.push(`${label}:`);
  lines.push(url);
  return lines;
}

function formatTicketCreated({
  ticket,
  actorName,
  assignees = [],
  parentTicket = null,
  attachmentCount = 0,
}) {
  const assigneeMention = buildMentionUsers(assignees, { includeJids: true });
  const lines = [
    `🆕 *New ${ticket.type || 'Ticket'} Created*`,
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Assignee: ${assigneeMention.text}`,
    `Status: ${ticket.status}`,
    `Priority: ${formatPriorityLabel(ticket.priority)}`,
    `Module: ${ticket.module}`,
  ];

  if (parentTicket?.ticketId) {
    lines.push(`Parent: ${parentTicket.ticketId} (${parentTicket.type || 'Parent'})`);
  }
  if (ticket.deadline) {
    lines.push(`Due date: ${formatDateOnly(ticket.deadline)}`);
  }
  if (attachmentCount > 0) {
    lines.push(`Attachments: ${attachmentCount} file${attachmentCount > 1 ? 's' : ''}`);
  }
  lines.push(`Created by: ${actorName}`);

  const descPreview = truncateText(stripHtmlToText(ticket.description), 160);
  if (descPreview) {
    lines.push('');
    lines.push(toWhatsappQuote(descPreview));
  }

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: assigneeMention.mentions,
  };
}

function formatTicketPublished({
  ticket,
  actorName,
  assignees = [],
  parentTicket = null,
}) {
  const assigneeMention = buildMentionUsers(assignees, { includeJids: true });
  const lines = [
    '🚀 *Draft Published*',
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Assignee: ${assigneeMention.text}`,
    `Status: ${ticket.status}`,
    `Priority: ${formatPriorityLabel(ticket.priority)}`,
    `Type: ${ticket.type}  •  ${ticket.module}`,
  ];
  if (parentTicket?.ticketId) {
    lines.push(`Parent: ${parentTicket.ticketId}`);
  }
  lines.push(`Published by: ${actorName}`);

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: assigneeMention.mentions,
  };
}

function formatTicketStatusUpdated({
  ticket,
  previousStatus,
  nextStatus,
  actorName,
  assignees = [],
}) {
  let heading = '🔄 *Status Updated*';
  let actorLabel = 'Updated by';

  if (previousStatus === 'TODO' && nextStatus === 'IN PROGRESS') {
    heading = '🔄 *Work Started*';
    actorLabel = 'Started by';
  } else if (nextStatus === 'DONE') {
    heading = '✅ *Ready for QA*';
    actorLabel = 'Completed by';
  } else if (nextStatus === 'VERIFIED') {
    heading = '🛡️ *QA Verified*';
    actorLabel = 'Verified by';
  } else if (
    (previousStatus === 'DONE' || previousStatus === 'VERIFIED') &&
    nextStatus === 'IN PROGRESS'
  ) {
    heading = '↩️ *Returned to Development*';
    actorLabel = 'Returned by';
  } else if (previousStatus === 'IN PROGRESS' && nextStatus === 'TODO') {
    heading = '⏸️ *Moved Back to To Do*';
    actorLabel = 'Updated by';
  }

  const lines = [
    heading,
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Status: ${previousStatus}  →  *${nextStatus}*`,
    `Assignee: ${formatAssignees(assignees)}`,
    `${actorLabel}: ${actorName}`,
  ];

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: [],
  };
}

function formatTicketReassigned({
  ticket,
  previousUsers = [],
  newUsers = [],
  actorName,
}) {
  const wasUnassigned = previousUsers.length === 0;
  const heading = wasUnassigned ? '👤 *Ticket Assigned*' : '🔁 *Ticket Reassigned*';
  const prevText =
    previousUsers.length > 0
      ? previousUsers.map((u) => (typeof u === 'string' ? u : u?.name)).filter(Boolean).join(', ')
      : 'Unassigned';
  const nextMention = buildMentionUsers(newUsers, { includeJids: true });

  const lines = [
    heading,
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Previous: ${prevText}`,
    `Assigned to: ${nextMention.text}`,
    `Status: ${ticket.status}`,
    `Updated by: ${actorName}`,
  ];

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: nextMention.mentions,
  };
}

function formatTicketUpdated({ ticket, actorName, changedFields = [] }) {
  const lines = [
    '📝 *Ticket Updated*',
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Updated by: ${actorName}`,
    '',
    'Changes:',
    ...changedFields.map((c) => `• ${c}`),
  ];

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: [],
  };
}

function formatCommentAdded({
  ticket,
  actorName,
  commentText,
  mentionedUsers = [],
  attachmentCount = 0,
}) {
  const mentionPayload = buildMentionUsers(mentionedUsers, { includeJids: true });
  const hasMentions = Array.isArray(mentionedUsers) && mentionedUsers.length > 0;
  const heading = hasMentions ? '💬 *New Comment & Mention*' : '💬 *New Comment*';

  const lines = [
    heading,
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `By: ${actorName}`,
  ];

  if (hasMentions) {
    lines.push(`Mentioned: ${mentionPayload.text}`);
  }
  if (attachmentCount > 0) {
    lines.push(`Attachments: ${attachmentCount} file${attachmentCount > 1 ? 's' : ''}`);
  }

  const snippet = truncateText(stripHtmlToText(commentText), 240);
  if (snippet) {
    lines.push('');
    lines.push(toWhatsappQuote(snippet));
  }

  appendLinkBlock(lines, getTicketUrl(ticket.ticketId), 'Reply in Tolii');
  return {
    text: lines.join('\n'),
    mentions: mentionPayload.mentions,
  };
}

function formatAttachmentsAdded({ ticket, actorName, files = [] }) {
  const names = files
    .map((f) => f.originalName || f.filename)
    .filter(Boolean)
    .slice(0, 5);
  const more = files.length > 5 ? ` (+${files.length - 5} more)` : '';
  const lines = [
    '📎 *Attachments Added*',
    '',
    `*${ticket.ticketId} — ${ticket.title}*`,
    '',
    `Files (${files.length}): ${names.join(', ')}${more}`,
    `Uploaded by: ${actorName}`,
  ];
  appendLinkBlock(lines, getTicketUrl(ticket.ticketId));
  return lines.join('\n');
}

function formatTicketLinkChanged({
  action = 'added',
  sourceTicket,
  targetTicket,
  linkType,
  actorName,
}) {
  const isAdded = action === 'added';
  const heading = isAdded ? '🔗 *Ticket Linked*' : '⛓️‍💥 *Ticket Link Removed*';
  const relLabel = String(linkType || 'relates_to').replace(/_/g, ' ');
  const lines = [
    heading,
    '',
    `*${sourceTicket.ticketId} — ${sourceTicket.title}*`,
    '',
    `Relation: ${sourceTicket.ticketId} ${relLabel} ${targetTicket.ticketId}`,
    `Linked issue: ${targetTicket.ticketId} — ${targetTicket.title}`,
    `Updated by: ${actorName}`,
  ];
  appendLinkBlock(lines, getTicketUrl(sourceTicket.ticketId));
  return lines.join('\n');
}

function formatTicketDeleted({ ticketCode, ticketType, title, moduleName, actorName }) {
  return [
    '🗑️ *Ticket Deleted*',
    '',
    `*${ticketCode} — ${title}*`,
    '',
    `Type: ${ticketType}  •  ${moduleName}`,
    `Deleted by: ${actorName}`,
  ].join('\n');
}

function formatReleasePublished({ release, actorName, linkedTicketCodes = [] }) {
  const lines = [
    '📦 *New APK Release*',
    '',
    `*${release.name}*`,
    '',
    `Version: v${release.version} (Build ${release.buildNumber})`,
    `Platform: ${release.platform}  •  ${release.framework}`,
    `Published by: ${actorName}`,
  ];
  if (linkedTicketCodes.length > 0) {
    lines.push(`Tickets: ${linkedTicketCodes.join(', ')}`);
  }
  const notes = truncateText(stripHtmlToText(release.releaseNotes), 180);
  if (notes) {
    lines.push('');
    lines.push(toWhatsappQuote(notes));
  }
  appendLinkBlock(lines, getReleaseUrl(release.id), 'Open Release');
  return lines.join('\n');
}

function formatReleaseArchived({ release, actorName }) {
  const lines = [
    '📁 *Release Archived*',
    '',
    `*${release.name}* (Build ${release.buildNumber})`,
    '',
    `Archived by: ${actorName}`,
  ];
  appendLinkBlock(lines, getReleaseUrl(release.id), 'Open Release');
  return lines.join('\n');
}

function formatTeamMemberChanged({ action, targetUser, actorName }) {
  const heading =
    action === 'invited' ? '👋 *Team Member Invited*' : '🛡️ *Team Role Updated*';
  const roleDesc = targetUser.additionalRole
    ? `${targetUser.role} + ${targetUser.additionalRole}`
    : targetUser.role;
  return [
    heading,
    '',
    `Member: ${targetUser.name} (${targetUser.email})`,
    `Role: ${roleDesc}`,
    `Updated by: ${actorName}`,
  ].join('\n');
}

module.exports = {
  APP_TIMEZONE,
  normalizeWhatsappDigits,
  buildMentionUsers,
  getDashboardBaseUrl,
  getTicketUrl,
  getReleaseUrl,
  stripHtmlToText,
  truncateText,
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
};
