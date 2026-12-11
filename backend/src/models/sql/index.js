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
};
