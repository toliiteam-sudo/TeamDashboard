const { getEffectiveRoles } = require('./rolePermissions');

function serializeUser(u) {
  if (!u) return null;
  return {
    _id: String(u.id),
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    additionalRole: u.additionalRole || null,
    roles: getEffectiveRoles(u),
    displayRole: u.displayRole,
    avatarInitial: u.avatarInitial,
    avatarTone: u.avatarTone,
    isActive: Boolean(u.isActive),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function serializeAttachment(a) {
  return {
    _id: String(a.id),
    id: a.id,
    filename: a.filename,
    originalName: a.originalName,
    fileType: a.fileType,
    sizeBytes: a.sizeBytes,
    durationLabel: a.durationLabel || '',
    previewLabel: a.previewLabel || '',
    url: a.url,
  };
}

function serializeTicket(t) {
  if (!t) return null;

  const sortedAssigneeLinks = [...(t.assigneeLinks || [])].sort(
    (a, b) => a.position - b.position
  );
  const assignees = sortedAssigneeLinks
    .map((link) => serializeUser(link.user))
    .filter(Boolean);

  const sortedComments = [...(t.comments || [])]
    .sort((a, b) => {
      const diff = new Date(a.createdAt) - new Date(b.createdAt);
      return diff !== 0 ? diff : a.id - b.id;
    })
    .map((c) => ({
      _id: String(c.id),
      id: c.id,
      author: serializeUser(c.author),
      text: c.text,
      displayTime: c.displayTime || '',
      attachments: (c.attachments || []).map(serializeAttachment),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));

  const sortedAttachments = [...(t.attachments || [])]
    .sort((a, b) => a.id - b.id)
    .map(serializeAttachment);

  const sortedHistory = [...(t.activityHistory || [])]
    .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.id - b.id))
    .map((h) => ({
      _id: String(h.id),
      id: h.id,
      text: h.text,
      displayTime: h.displayTime,
      createdAt: h.createdAt,
    }));

  return {
    _id: String(t.id),
    id: t.id,
    ticketId: t.ticketId,
    sequenceNumber: t.sequenceNumber,
    title: t.title,
    description: t.description,
    type: t.type,
    priority: t.priority,
    status: t.status,
    module: t.module,
    workflowTag: t.workflowTag || '',
    reporter: serializeUser(t.reporter),
    assignees,
    deadline: t.deadline || null,
    expectedBehaviour: t.expectedBehaviour || '',
    actualBehaviour: t.actualBehaviour || '',
    stepsToReproduce: t.stepsToReproduce || '',
    device: t.device || '',
    operatingSystem: t.operatingSystem || '',
    appVersion: t.appVersion || '',
    attachments: sortedAttachments,
    comments: sortedComments,
    activityHistory: sortedHistory,
    replyCount: t.replyCount,
    isDraft: Boolean(t.isDraft),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function serializeRelease(r) {
  if (!r) return null;
  const sortedLinks = [...(r.releaseTicketLinks || [])].sort(
    (a, b) => a.position - b.position
  );
  return {
    _id: String(r.id),
    id: r.id,
    name: r.name,
    version: r.version,
    buildNumber: r.buildNumber,
    platform: r.platform,
    framework: r.framework,
    releaseDate: r.releaseDate,
    status: r.status,
    isCurrent: Boolean(r.isCurrent),
    apkSource: r.apkSource,
    apkUrl: r.apkUrl,
    releaseNotes: r.releaseNotes,
    checklistNote: r.checklistNote,
    linkedTickets: sortedLinks
      .map((l) => l.ticket?.ticketId)
      .filter(Boolean),
    createdBy: serializeUser(r.createdBy),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function serializeActivity(a) {
  return {
    _id: String(a.id),
    id: a.id,
    actor: serializeUser(a.actor),
    action: a.action,
    ticket: a.ticketRefId ? String(a.ticketRefId) : null,
    ticketId: a.ticketCode,
    description: a.description,
    displayTime: a.displayTime || '',
    createdAt: a.createdAt,
  };
}

function serializeNotification(n) {
  return {
    _id: String(n.id),
    id: n.id,
    user: String(n.userId),
    category: n.category,
    title: n.title,
    message: n.message,
    subLabel: n.subLabel || '',
    ticketId: n.ticketCode || '',
    actionUrl: n.actionUrl || '',
    displayTime: n.displayTime || '',
    read: Boolean(n.read),
    createdAt: n.createdAt,
  };
}

function serializeSettings(s) {
  if (!s) return null;
  return {
    _id: String(s.id),
    id: s.id,
    key: s.settingKey,
    workspaceName: s.workspaceName,
    defaultPriority: s.defaultPriority,
    workspaceInformation: s.workspaceInformation,
    notificationPreferences: {
      assignment: Boolean(s.prefAssignment),
      comment: Boolean(s.prefComment),
      deadline: Boolean(s.prefDeadline),
      release: Boolean(s.prefRelease),
    },
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

module.exports = {
  serializeUser,
  serializeTicket,
  serializeRelease,
  serializeActivity,
  serializeNotification,
  serializeSettings,
};
