const APP_TIMEZONE = process.env.APP_TIMEZONE || 'Asia/Kolkata';
const DEFAULT_PUBLIC_URL = 'https://dashboard.tolii.in';
const DIVIDER = '──────────────────────';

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

function formatTimestamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: APP_TIMEZONE,
  });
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

function truncateText(text, maxLen = 220) {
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

function formatPriorityBadge(priority) {
  const p = String(priority || 'HIGH').toUpperCase();
  const icon =
    p === 'CRITICAL'
      ? '🔴'
      : p === 'HIGH'
      ? '🟠'
      : p === 'MEDIUM'
      ? '🟡'
      : '🟢';
  return `${icon} *Priority:* \`${p}\``;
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

function appendLinkBlock(lines, label, url) {
  lines.push('');
  lines.push(`🔗 *${label}:*`);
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
  const typeLabel = String(ticket.type || 'Ticket').toUpperCase();
  const lines = [
    `🆕 *NEW ${typeLabel} CREATED* · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `👤 *Assigned To:* ${assigneeMention.text}`,
    `📌 *Status:* \`${ticket.status}\`   |   ${formatPriorityBadge(ticket.priority)}`,
    `🗂️ *Type:* \`${ticket.type}\`   ·   *Module:* ${ticket.module}`,
  ];

  if (parentTicket?.ticketId) {
    lines.push(`🧬 *Parent:* \`${parentTicket.ticketId}\` (${parentTicket.type || 'Parent'})`);
  }
  if (ticket.deadline) {
    lines.push(`📅 *Due Date:* ${formatDateOnly(ticket.deadline)}`);
  }
  if (attachmentCount > 0) {
    lines.push(`📎 *Attachments:* ${attachmentCount} file${attachmentCount > 1 ? 's' : ''}`);
  }
  lines.push(`✍️ *Created By:* ${actorName}   ·   🕒 ${formatTimestamp()}`);

  const descPreview = truncateText(stripHtmlToText(ticket.description), 180);
  if (descPreview) {
    lines.push('');
    lines.push('📝 *Summary*');
    lines.push(toWhatsappQuote(descPreview));
  }

  appendLinkBlock(lines, 'Open Issue', getTicketUrl(ticket.ticketId));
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
    `🚀 *DRAFT PUBLISHED* · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `👤 *Assigned To:* ${assigneeMention.text}`,
    `📌 *Status:* \`${ticket.status}\`   |   ${formatPriorityBadge(ticket.priority)}`,
    `🗂️ *Type:* \`${ticket.type}\`   ·   *Module:* ${ticket.module}`,
  ];
  if (parentTicket?.ticketId) {
    lines.push(`🧬 *Parent:* \`${parentTicket.ticketId}\``);
  }
  lines.push(`✍️ *Published By:* ${actorName}   ·   🕒 ${formatTimestamp()}`);
  appendLinkBlock(lines, 'Open Issue', getTicketUrl(ticket.ticketId));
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
  let heading = '🔄 *TICKET STATUS UPDATED*';
  let note = `Status moved by ${actorName}.`;
  let linkLabel = 'Open Issue';

  if (previousStatus === 'TODO' && nextStatus === 'IN PROGRESS') {
    heading = '🔄 *TICKET IN PROGRESS*';
    note = `${actorName} started development on this issue.`;
  } else if (nextStatus === 'DONE') {
    heading = '✅ *TICKET COMPLETED (READY FOR QA)*';
    note = `${actorName} completed work and submitted for QA verification.`;
    linkLabel = 'Verify Issue';
  } else if (nextStatus === 'VERIFIED') {
    heading = '🛡️ *TICKET QA VERIFIED*';
    note = `QA passed and verified by ${actorName}.`;
  } else if (
    (previousStatus === 'DONE' || previousStatus === 'VERIFIED') &&
    nextStatus === 'IN PROGRESS'
  ) {
    heading = '↩️ *QA RETURNED TO DEVELOPMENT*';
    note = `${actorName} sent this issue back to In Progress.`;
  } else if (previousStatus === 'IN PROGRESS' && nextStatus === 'TODO') {
    heading = '⏸️ *TICKET MOVED BACK TO TODO*';
    note = `${actorName} paused work and returned it to To Do.`;
  }

  const lines = [
    `${heading} · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `📊 *Transition:* \`${previousStatus}\`  ➜  \`${nextStatus}\``,
    `👤 *Assignee:* ${formatAssignees(assignees)}`,
    `🗂️ *Type:* \`${ticket.type}\`   |   ${formatPriorityBadge(ticket.priority)}   ·   *Module:* ${ticket.module}`,
    `✍️ *Updated By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
    `💬 _${note}_`,
  ];
  appendLinkBlock(lines, linkLabel, getTicketUrl(ticket.ticketId));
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
  const heading = wasUnassigned ? '👤 *TICKET ASSIGNED*' : '🔁 *TICKET REASSIGNED*';
  const prevText =
    previousUsers.length > 0
      ? previousUsers.map((u) => (typeof u === 'string' ? u : u?.name)).filter(Boolean).join(', ')
      : 'Unassigned';
  const nextMention = buildMentionUsers(newUsers, { includeJids: true });

  const lines = [
    `${heading} · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `👥 *Previous:* ${prevText}`,
    `👉 *Assigned To:* ${nextMention.text}`,
    `📌 *Status:* \`${ticket.status}\`   |   ${formatPriorityBadge(ticket.priority)}`,
    `✍️ *Updated By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];
  appendLinkBlock(lines, 'Open Issue', getTicketUrl(ticket.ticketId));
  return {
    text: lines.join('\n'),
    mentions: nextMention.mentions,
  };
}

function formatTicketUpdated({ ticket, actorName, changedFields = [] }) {
  const lines = [
    `📝 *TICKET UPDATED* · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `📌 *Status:* \`${ticket.status}\`   |   ${formatPriorityBadge(ticket.priority)}`,
    `✍️ *Updated By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
    '',
    '📋 *What Changed*',
    ...changedFields.map((c) => `• ${c}`),
  ];
  appendLinkBlock(lines, 'Open Issue', getTicketUrl(ticket.ticketId));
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
  const heading = hasMentions ? '💬 *NEW COMMENT & MENTION*' : '💬 *NEW COMMENT*';
  const lines = [
    `${heading} · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `🗣️ *Comment By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];

  if (hasMentions) {
    lines.push(`🔔 *Mentioned:* ${mentionPayload.text}`);
  }
  if (attachmentCount > 0) {
    lines.push(`📎 *Attachments:* ${attachmentCount} file${attachmentCount > 1 ? 's' : ''}`);
  }

  const snippet = truncateText(stripHtmlToText(commentText), 280);
  if (snippet) {
    lines.push('');
    lines.push(toWhatsappQuote(snippet));
  }

  appendLinkBlock(lines, 'Reply in Dashboard', getTicketUrl(ticket.ticketId));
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
    `📎 *ATTACHMENTS ADDED* · \`${ticket.ticketId}\``,
    `*${ticket.title}*`,
    DIVIDER,
    `📄 *Files (${files.length}):* ${names.join(', ')}${more}`,
    `✍️ *Uploaded By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];
  appendLinkBlock(lines, 'View Attachments', getTicketUrl(ticket.ticketId));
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
  const heading = isAdded ? '🔗 *TICKET LINK ADDED*' : '⛓️‍💥 *TICKET LINK REMOVED*';
  const relLabel = String(linkType || 'relates_to').replace(/_/g, ' ');
  const lines = [
    `${heading} · \`${sourceTicket.ticketId}\``,
    `*${sourceTicket.title}*`,
    DIVIDER,
    `🔀 *Relation:* \`${sourceTicket.ticketId}\` *${relLabel}* \`${targetTicket.ticketId}\``,
    `🎯 *Linked Issue:* \`${targetTicket.ticketId}\` — ${targetTicket.title}`,
    `✍️ *Updated By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];
  appendLinkBlock(lines, 'Open Issue', getTicketUrl(sourceTicket.ticketId));
  return lines.join('\n');
}

function formatTicketDeleted({ ticketCode, ticketType, title, moduleName, actorName }) {
  return [
    `🗑️ *TICKET DELETED* · \`${ticketCode}\``,
    `*${title}*`,
    DIVIDER,
    `🗂️ *Type:* \`${ticketType}\`   ·   *Module:* ${moduleName}`,
    `✍️ *Deleted By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ].join('\n');
}

function formatReleasePublished({ release, actorName, linkedTicketCodes = [] }) {
  const lines = [
    `📦 *NEW APK RELEASE PUBLISHED*`,
    `*${release.name}*`,
    DIVIDER,
    `🏷️ *Version:* \`v${release.version}\` (Build \`${release.buildNumber}\`)`,
    `📱 *Platform:* ${release.platform} · ${release.framework}`,
    `✍️ *Published By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];
  if (linkedTicketCodes.length > 0) {
    lines.push(`🎫 *Included Tickets:* ${linkedTicketCodes.map((c) => `\`${c}\``).join(', ')}`);
  }
  const notes = truncateText(stripHtmlToText(release.releaseNotes), 200);
  if (notes) {
    lines.push('');
    lines.push('🗒️ *Release Notes*');
    lines.push(toWhatsappQuote(notes));
  }
  appendLinkBlock(lines, 'Open Release', getReleaseUrl(release.id));
  return lines.join('\n');
}

function formatReleaseArchived({ release, actorName }) {
  const lines = [
    `📁 *RELEASE ARCHIVED*`,
    `*${release.name}* (Build \`${release.buildNumber}\`)`,
    DIVIDER,
    `✍️ *Archived By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
  ];
  appendLinkBlock(lines, 'Open Release', getReleaseUrl(release.id));
  return lines.join('\n');
}

function formatTeamMemberChanged({ action, targetUser, actorName }) {
  const heading =
    action === 'invited' ? '👋 *TEAM MEMBER INVITED*' : '🛡️ *TEAM ROLE UPDATED*';
  const roleDesc = targetUser.additionalRole
    ? `${targetUser.role} + ${targetUser.additionalRole}`
    : targetUser.role;
  return [
    heading,
    DIVIDER,
    `👤 *Member:* ${targetUser.name} (${targetUser.email})`,
    `🔑 *Role:* \`${roleDesc}\``,
    `✍️ *Updated By:* ${actorName}   ·   🕒 ${formatTimestamp()}`,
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
