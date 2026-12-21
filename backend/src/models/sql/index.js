const sequelize = require('../../config/sequelize');

const User = require('./User')(sequelize);
const Ticket = require('./Ticket')(sequelize);
const TicketAssignee = require('./TicketAssignee')(sequelize);
const TicketComment = require('./TicketComment')(sequelize);
const TicketAttachment = require('./TicketAttachment')(sequelize);
const TicketActivityHistory = require('./TicketActivityHistory')(sequelize);
const Release = require('./Release')(sequelize);
const ReleaseTicket = require('./ReleaseTicket')(sequelize);
const Activity = require('./Activity')(sequelize);
const Notification = require('./Notification')(sequelize);
const WorkspaceSettings = require('./WorkspaceSettings')(sequelize);
const TicketCounter = require('./TicketCounter')(sequelize);
const TicketLink = require('./TicketLink')(sequelize);
const WhatsappSettings = require('./WhatsappSettings')(sequelize);
const WhatsappAuthCred = require('./WhatsappAuthCred')(sequelize);
const WhatsappAuthKey = require('./WhatsappAuthKey')(sequelize);
const WhatsappOutbox = require('./WhatsappOutbox')(sequelize);
const Project = require('./Project')(sequelize);
const ProjectMember = require('./ProjectMember')(sequelize);
const McpCredential = require('./McpCredential')(sequelize);
const McpAuditLog = require('./McpAuditLog')(sequelize);
const McpIdempotencyKey = require('./McpIdempotencyKey')(sequelize);

// Project <-> Users (Memberships & Creator)
Project.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
Project.hasMany(ProjectMember, { foreignKey: 'projectId', as: 'memberships' });
ProjectMember.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
ProjectMember.belongsTo(User, { foreignKey: 'userId', as: 'user' });
ProjectMember.belongsTo(User, { foreignKey: 'addedById', as: 'addedBy' });
User.hasMany(ProjectMember, { foreignKey: 'userId', as: 'projectMemberships' });
Project.belongsToMany(User, {
  through: ProjectMember,
  foreignKey: 'projectId',
  otherKey: 'userId',
  as: 'members',
});
User.belongsToMany(Project, {
  through: ProjectMember,
  foreignKey: 'userId',
  otherKey: 'projectId',
  as: 'projects',
});

// Project <-> Scoped Entities
Project.hasMany(Ticket, { foreignKey: 'projectId', as: 'tickets' });
Ticket.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(Release, { foreignKey: 'projectId', as: 'releases' });
Release.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(Activity, { foreignKey: 'projectId', as: 'activities' });
Activity.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(Notification, { foreignKey: 'projectId', as: 'notifications' });
Notification.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasOne(WhatsappSettings, { foreignKey: 'projectId', as: 'whatsappSettings' });
WhatsappSettings.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
Project.hasMany(WhatsappOutbox, { foreignKey: 'projectId', as: 'whatsappOutbox' });
WhatsappOutbox.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });

// Ticket <-> User (Reporter & Ordered Assignees)
User.hasMany(Ticket, { foreignKey: 'reporterId', as: 'reportedTickets' });
Ticket.belongsTo(User, { foreignKey: 'reporterId', as: 'reporter' });

Ticket.belongsToMany(User, {
  through: TicketAssignee,
  foreignKey: 'ticketId',
  otherKey: 'userId',
  as: 'assignees',
});
User.belongsToMany(Ticket, {
  through: TicketAssignee,
  foreignKey: 'userId',
  otherKey: 'ticketId',
  as: 'assignedTickets',
});
Ticket.hasMany(TicketAssignee, { foreignKey: 'ticketId', as: 'assigneeLinks' });
TicketAssignee.belongsTo(Ticket, { foreignKey: 'ticketId' });
TicketAssignee.belongsTo(User, { foreignKey: 'userId', as: 'user' });

// Ticket <-> Comments <-> Author
Ticket.hasMany(TicketComment, { foreignKey: 'ticketId', as: 'comments' });
TicketComment.belongsTo(Ticket, { foreignKey: 'ticketId' });
TicketComment.belongsTo(User, { foreignKey: 'authorId', as: 'author' });

// Ticket / Comment <-> Attachments
Ticket.hasMany(TicketAttachment, { foreignKey: 'ticketId', as: 'attachments' });
TicketAttachment.belongsTo(Ticket, { foreignKey: 'ticketId' });
TicketComment.hasMany(TicketAttachment, { foreignKey: 'commentId', as: 'attachments' });
TicketAttachment.belongsTo(TicketComment, { foreignKey: 'commentId' });

// Ticket <-> Activity History
Ticket.hasMany(TicketActivityHistory, { foreignKey: 'ticketId', as: 'activityHistory' });
TicketActivityHistory.belongsTo(Ticket, { foreignKey: 'ticketId' });

// Release <-> User & Linked Tickets
Release.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
Release.belongsToMany(Ticket, {
  through: ReleaseTicket,
  foreignKey: 'releaseId',
  otherKey: 'ticketId',
  as: 'linkedTickets',
});
Ticket.belongsToMany(Release, {
  through: ReleaseTicket,
  foreignKey: 'ticketId',
  otherKey: 'releaseId',
  as: 'releases',
});
Release.hasMany(ReleaseTicket, { foreignKey: 'releaseId', as: 'releaseTicketLinks' });
ReleaseTicket.belongsTo(Release, { foreignKey: 'releaseId' });
ReleaseTicket.belongsTo(Ticket, { foreignKey: 'ticketId', as: 'ticket' });

// Activity <-> User & Ticket
Activity.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
Activity.belongsTo(Ticket, { foreignKey: 'ticketRefId', as: 'ticket' });

// Notification <-> User
Notification.belongsTo(User, { foreignKey: 'userId', as: 'user' });
Notification.belongsTo(User, { foreignKey: 'actorId', as: 'actor' });
User.hasMany(Notification, { foreignKey: 'userId', as: 'notifications' });

// Ticket Hierarchy (Parent <-> Children)
Ticket.belongsTo(Ticket, { foreignKey: 'parentId', as: 'parent' });
Ticket.hasMany(Ticket, { foreignKey: 'parentId', as: 'children' });

// Ticket Relationships (TicketLink)
Ticket.hasMany(TicketLink, { foreignKey: 'sourceTicketId', as: 'outgoingLinks' });
Ticket.hasMany(TicketLink, { foreignKey: 'targetTicketId', as: 'incomingLinks' });
TicketLink.belongsTo(Ticket, { foreignKey: 'sourceTicketId', as: 'sourceTicket' });
TicketLink.belongsTo(Ticket, { foreignKey: 'targetTicketId', as: 'targetTicket' });
TicketLink.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });

// MCP Credentials, Audit Logs, Idempotency Keys
User.hasMany(McpCredential, { foreignKey: 'userId', as: 'mcpCredentials' });
McpCredential.belongsTo(User, { foreignKey: 'userId', as: 'user' });
McpCredential.belongsTo(User, { foreignKey: 'createdById', as: 'createdBy' });
McpCredential.hasMany(McpAuditLog, { foreignKey: 'credentialId', as: 'auditLogs' });
McpAuditLog.belongsTo(McpCredential, { foreignKey: 'credentialId', as: 'credential' });
McpAuditLog.belongsTo(User, { foreignKey: 'userId', as: 'user' });
McpAuditLog.belongsTo(Project, { foreignKey: 'projectId', as: 'project' });
McpCredential.hasMany(McpIdempotencyKey, { foreignKey: 'credentialId', as: 'idempotencyKeys' });
McpIdempotencyKey.belongsTo(McpCredential, { foreignKey: 'credentialId', as: 'credential' });

module.exports = {
  sequelize,
  User,
  Ticket,
  TicketAssignee,
  TicketComment,
  TicketAttachment,
  TicketActivityHistory,
  Release,
  ReleaseTicket,
  Activity,
  Notification,
  WorkspaceSettings,
  TicketCounter,
  TicketLink,
  WhatsappSettings,
  WhatsappAuthCred,
  WhatsappAuthKey,
  WhatsappOutbox,
  Project,
  ProjectMember,
  McpCredential,
  McpAuditLog,
  McpIdempotencyKey,
};
