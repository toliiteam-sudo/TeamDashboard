const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

require('../src/config/loadEnv');

process.env.NODE_ENV = 'test';
process.env.WHATSAPP_ENABLED = 'false';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-only-ephemeral-jwt-secret-key-0123456789';

const app = require('../src/app');
const {
  sequelize,
  User,
  Project,
  ProjectMember,
  Ticket,
  TicketCounter,
  Release,
  Activity,
  Notification,
} = require('../src/models/sql');
const {
  notifyTeam,
  notifyTeamWithMentions,
  notifyUsers,
} = require('../src/utils/notificationHelper');

let server;
let baseUrl;
let globalAdmin;
let multiProjUser;
let projAOnlyDev;
let projBViewer;
let outsiderUser;

let globalAdminToken;
let multiProjToken;
let projAOnlyToken;
let projBViewerToken;
let outsiderToken;

let projA;
let projB;

const createdUserIds = [];
const createdProjectIds = [];
const createdTicketIds = [];
const createdReleaseIds = [];
const createdActivityIds = [];
const createdNotificationIds = [];

function signToken(user) {
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

function authHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function createTestUser(prefix, role = 'Developer', additionalRole = null) {
  const suffix = crypto.randomBytes(4).toString('hex');
  const user = await User.create({
    name: `${prefix} ${suffix}`,
    email: `p31-${prefix.toLowerCase()}-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
    role,
    additionalRole,
    displayRole: role,
    avatarInitial: prefix.charAt(0).toUpperCase(),
    avatarTone: 'blue',
    isActive: true,
  });
  createdUserIds.push(user.id);
  return user;
}

test.before(async () => {
  await sequelize.authenticate();

  globalAdmin = await createTestUser('GA31', 'Administrator');
  multiProjUser = await createTestUser('Multi31', 'Developer');
  projAOnlyDev = await createTestUser('DevA31', 'Developer');
  projBViewer = await createTestUser('ViewB31', 'Developer');
  outsiderUser = await createTestUser('Out31', 'Developer');

  globalAdminToken = signToken(globalAdmin);
  multiProjToken = signToken(multiProjUser);
  projAOnlyToken = signToken(projAOnlyDev);
  projBViewerToken = signToken(projBViewer);
  outsiderToken = signToken(outsiderUser);

  const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
  projA = await Project.create({
    projectKey: `P3A${suf}`,
    name: `Project Alpha ${suf}`,
    status: 'Active',
    defaultPriority: 'HIGH',
    createdById: globalAdmin.id,
  });
  projB = await Project.create({
    projectKey: `P3B${suf}`,
    name: `Project Beta ${suf}`,
    status: 'Active',
    defaultPriority: 'LOW',
    createdById: globalAdmin.id,
  });
  createdProjectIds.push(projA.id, projB.id);

  // multiProjUser belongs to BOTH A & B; projAOnlyDev only to A; projBViewer (Viewer) only to B
  await ProjectMember.bulkCreate([
    { projectId: projA.id, userId: multiProjUser.id, projectRole: 'Developer' },
    { projectId: projB.id, userId: multiProjUser.id, projectRole: 'Developer' },
    { projectId: projA.id, userId: projAOnlyDev.id, projectRole: 'Developer' },
    { projectId: projB.id, userId: projBViewer.id, projectRole: 'Viewer' },
  ]);

  const tA = await Ticket.create({
    projectId: projA.id,
    ticketId: `${projA.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Alpha Bug',
    description: 'Alpha desc',
    type: 'Bug',
    priority: 'HIGH',
    status: 'TODO',
    module: 'Booking',
    reporterId: projAOnlyDev.id,
  });
  const tB = await Ticket.create({
    projectId: projB.id,
    ticketId: `${projB.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Beta Feature',
    description: 'Beta desc',
    type: 'Feature',
    priority: 'LOW',
    status: 'IN PROGRESS',
    module: 'Payments',
    reporterId: multiProjUser.id,
  });
  createdTicketIds.push(tA.id, tB.id);

  const relA = await Release.create({
    projectId: projA.id,
    name: `${projA.projectKey} v1.0.0`,
    version: '1.0.0',
    buildNumber: 10,
    releaseDate: new Date(),
    status: 'Current',
    isCurrent: true,
    createdById: globalAdmin.id,
  });
  createdReleaseIds.push(relA.id);

  const actA = await Activity.create({
    projectId: projA.id,
    actorId: projAOnlyDev.id,
    action: 'created',
    ticketRefId: tA.id,
    ticketCode: tA.ticketId,
    description: 'Created Alpha ticket',
  });
  const actB = await Activity.create({
    projectId: projB.id,
    actorId: multiProjUser.id,
    action: 'created',
    ticketRefId: tB.id,
    ticketCode: tB.ticketId,
    description: 'Created Beta ticket',
  });
  createdActivityIds.push(actA.id, actB.id);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (createdNotificationIds.length > 0) {
    await Notification.destroy({ where: { id: createdNotificationIds } });
  }
  await Notification.destroy({ where: { projectId: createdProjectIds } });
  if (createdActivityIds.length > 0) {
    await Activity.destroy({ where: { id: createdActivityIds } });
  }
  if (createdReleaseIds.length > 0) {
    await Release.destroy({ where: { id: createdReleaseIds } });
  }
  if (createdTicketIds.length > 0) {
    await Ticket.destroy({ where: { id: createdTicketIds } });
  }
  if (createdProjectIds.length > 0) {
    await ProjectMember.destroy({ where: { projectId: createdProjectIds } });
    await TicketCounter.destroy({
      where: { counterKey: createdProjectIds.map((id) => `project:${id}:tickets`) },
    });
    await Project.destroy({ where: { id: createdProjectIds } });
  }
  if (createdUserIds.length > 0) {
    await User.destroy({ where: { id: createdUserIds } });
  }
});

test('Dashboard requires project context and isolates data between projects', async () => {
  const missingCtx = await fetch(`${baseUrl}/api/dashboard`, {
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(missingCtx.status, 400);

  // Global Admin accesses both projects without membership rows
  const [dashA, dashB] = await Promise.all([
    fetch(`${baseUrl}/api/dashboard`, {
      headers: authHeaders(globalAdminToken, { 'X-Project-Id': String(projA.id) }),
    }),
    fetch(`${baseUrl}/api/dashboard`, {
      headers: authHeaders(globalAdminToken, { 'X-Project-Id': String(projB.id) }),
    }),
  ]);
  assert.equal(dashA.status, 200);
  assert.equal(dashB.status, 200);

  const bodyA = await dashA.json();
  const bodyB = await dashB.json();

  assert.equal(bodyA.project.id, projA.id);
  assert.equal(bodyA.kpis.total, 1);
  assert.equal(bodyA.recentTickets[0].ticketId, `${projA.projectKey}-001`);
  assert.equal(bodyA.recentTickets[0].projectId, projA.id);
  assert.equal(bodyA.latestRelease.projectId, projA.id);
  assert.equal(bodyA.recentActivities[0].projectId, projA.id);

  assert.equal(bodyB.project.id, projB.id);
  assert.equal(bodyB.kpis.total, 1);
  assert.equal(bodyB.recentTickets[0].ticketId, `${projB.projectKey}-001`);
  assert.equal(bodyB.latestRelease, null);
  assert.equal(bodyB.recentActivities[0].projectId, projB.id);

  // Member of A can access A, denied on B (403); Outsider denied on A (403)
  const memARes = await fetch(`${baseUrl}/api/dashboard?projectId=${projA.id}`, {
    headers: authHeaders(projAOnlyToken),
  });
  assert.equal(memARes.status, 200);

  const memAOnB = await fetch(`${baseUrl}/api/dashboard?projectId=${projB.id}`, {
    headers: authHeaders(projAOnlyToken),
  });
  assert.equal(memAOnB.status, 403);

  const outOnA = await fetch(`${baseUrl}/api/dashboard?projectId=${projA.id}`, {
    headers: authHeaders(outsiderToken),
  });
  assert.equal(outOnA.status, 403);

  // Viewer has read-only dashboard access on B
  const viewerOnB = await fetch(`${baseUrl}/api/dashboard?projectId=${projB.id}`, {
    headers: authHeaders(projBViewerToken),
  });
  assert.equal(viewerOnB.status, 200);

  // Multi-project user accesses both A and B
  const multiOnB = await fetch(`${baseUrl}/api/dashboard?projectId=${projB.id}`, {
    headers: authHeaders(multiProjToken),
  });
  assert.equal(multiOnB.status, 200);
});

test('Archived project dashboard remains readable', async () => {
  await projB.update({ status: 'Archived', archivedAt: new Date() });
  try {
    const res = await fetch(`${baseUrl}/api/dashboard`, {
      headers: authHeaders(projBViewerToken, { 'X-Project-Id': String(projB.id) }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.project.status, 'Archived');
  } finally {
    await projB.update({ status: 'Active', archivedAt: null });
  }
});

test('Project-specific team and user picker filtering isolates members', async () => {
  // Missing project context on /api/users/team -> 400
  const missingTeam = await fetch(`${baseUrl}/api/users/team`, {
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(missingTeam.status, 400);

  // Unauthorized on /api/users/team -> 403
  const unauthTeam = await fetch(`${baseUrl}/api/users/team?projectId=${projA.id}`, {
    headers: authHeaders(outsiderToken),
  });
  assert.equal(unauthTeam.status, 403);

  // /api/users?projectId=A returns only Project A members (multiProjUser & projAOnlyDev)
  const usersARes = await fetch(`${baseUrl}/api/users?projectId=${projA.id}`, {
    headers: authHeaders(projAOnlyToken),
  });
  assert.equal(usersARes.status, 200);
  const usersABody = await usersARes.json();
  const idsA = usersABody.users.map((u) => u.id).sort();
  assert.deepEqual(idsA, [multiProjUser.id, projAOnlyDev.id].sort());

  // /api/users without projectId preserves global list (includes outsiderUser)
  const globalUsersRes = await fetch(`${baseUrl}/api/users`, {
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(globalUsersRes.status, 200);
  const globalUsersBody = await globalUsersRes.json();
  assert.ok(globalUsersBody.users.some((u) => u.id === outsiderUser.id));

  // /api/users/team?projectId=B returns only Project B members and Project B tickets
  const teamBRes = await fetch(`${baseUrl}/api/users/team?projectId=${projB.id}`, {
    headers: authHeaders(projBViewerToken),
  });
  assert.equal(teamBRes.status, 200);
  const teamBBody = await teamBRes.json();
  assert.equal(teamBBody.totalTickets, 1);
  assert.equal(teamBBody.tickets[0].projectId, projB.id);
  const teamBUserIds = teamBBody.members.map((m) => m.user.id).sort();
  assert.deepEqual(teamBUserIds, [multiProjUser.id, projBViewer.id].sort());
});

test('Notifications are project-scoped, block cross-project access, and preserve projectId = NULL', async () => {
  await notifyTeam({
    projectId: projA.id,
    actorId: projAOnlyDev.id,
    category: 'Ticket created',
    title: 'Alpha Notice',
    message: 'Alpha body',
    ticketCode: `${projA.projectKey}-001`,
  });

  await notifyTeamWithMentions({
    projectId: projB.id,
    actorId: multiProjUser.id,
    mentionedUserIds: [projBViewer.id],
    mentionTitle: 'Mention in Beta',
    mentionMessage: 'Beta mention',
    defaultTitle: 'Comment in Beta',
    defaultMessage: 'Beta comment',
    ticketCode: `${projB.projectKey}-001`,
  });

  // Global notification (projectId = NULL)
  await notifyUsers({
    userIds: [projAOnlyDev.id, outsiderUser.id],
    projectId: null,
    category: 'Assignment',
    title: 'Global System Notice',
    message: 'System wide',
  });

  // projBViewer does NOT receive Project A notification; outsiderUser does NOT receive A or B
  const notifAForViewer = await Notification.findOne({
    where: { userId: projBViewer.id, projectId: projA.id },
  });
  assert.equal(notifAForViewer, null);

  const notifAForOutsider = await Notification.findOne({
    where: { userId: outsiderUser.id, projectId: projA.id },
  });
  assert.equal(notifAForOutsider, null);

  // Global Admin receives Project A notification
  const notifAForGA = await Notification.findOne({
    where: { userId: globalAdmin.id, projectId: projA.id },
  });
  assert.ok(notifAForGA);

  // multiProjUser filters notifications by projectId=A vs projectId=B vs unfiltered (includes NULL)
  const listARes = await fetch(`${baseUrl}/api/users/notifications?projectId=${projA.id}`, {
    headers: authHeaders(multiProjToken),
  });
  assert.equal(listARes.status, 200);
  const listABody = await listARes.json();
  assert.ok(listABody.notifications.every((n) => n.projectId === projA.id));
  assert.ok(listABody.notifications.some((n) => n.title === 'Alpha Notice'));

  // Cross-project notification query denied (403)
  const crossNotifRes = await fetch(
    `${baseUrl}/api/users/notifications?projectId=${projB.id}`,
    { headers: authHeaders(projAOnlyToken) }
  );
  assert.equal(crossNotifRes.status, 403);

  // Global notification (projectId = NULL) visible in unfiltered list for outsiderUser
  const outNotifRes = await fetch(`${baseUrl}/api/users/notifications`, {
    headers: authHeaders(outsiderToken),
  });
  assert.equal(outNotifRes.status, 200);
  const outNotifBody = await outNotifRes.json();
  const globalNotif = outNotifBody.notifications.find((n) => n.title === 'Global System Notice');
  assert.ok(globalNotif);
  assert.equal(globalNotif.projectId, null);
  createdNotificationIds.push(globalNotif.id);

  // Marking Project A notification read with wrong X-Project-Id (projB) returns 403
  const multiNotifA = listABody.notifications[0];
  const wrongCtxRead = await fetch(
    `${baseUrl}/api/users/notifications/${multiNotifA.id}/read`,
    {
      method: 'PATCH',
      headers: authHeaders(multiProjToken, { 'X-Project-Id': String(projB.id) }),
    }
  );
  assert.equal(wrongCtxRead.status, 403);

  // Marking Project A notification read with valid context succeeds (200)
  const validCtxRead = await fetch(
    `${baseUrl}/api/users/notifications/${multiNotifA.id}/read`,
    {
      method: 'PATCH',
      headers: authHeaders(multiProjToken, { 'X-Project-Id': String(projA.id) }),
    }
  );
  assert.equal(validCtxRead.status, 200);
  assert.equal((await validCtxRead.json()).notification.read, true);

  // Global notification (projectId = NULL) can be marked read normally
  const globalReadRes = await fetch(
    `${baseUrl}/api/users/notifications/${globalNotif.id}/read`,
    {
      method: 'PATCH',
      headers: authHeaders(outsiderToken),
    }
  );
  assert.equal(globalReadRes.status, 200);
  assert.equal((await globalReadRes.json()).notification.read, true);
});

test('Project-specific read-all marks only active project notifications read and leaves other projects and global unread', async () => {
  const [nA, nB, nGlobal] = await Notification.bulkCreate([
    {
      userId: multiProjUser.id,
      projectId: projA.id,
      category: 'Ticket created',
      title: 'ReadAll Project A',
      message: 'A unread',
      read: false,
    },
    {
      userId: multiProjUser.id,
      projectId: projB.id,
      category: 'Ticket created',
      title: 'ReadAll Project B',
      message: 'B unread',
      read: false,
    },
    {
      userId: multiProjUser.id,
      projectId: null,
      category: 'Assignment',
      title: 'ReadAll Global',
      message: 'Global unread',
      read: false,
    },
  ]);
  createdNotificationIds.push(nA.id, nB.id, nGlobal.id);

  const readAllRes = await fetch(`${baseUrl}/api/users/notifications/read-all`, {
    method: 'PATCH',
    headers: authHeaders(multiProjToken, { 'X-Project-Id': String(projA.id) }),
  });
  assert.equal(readAllRes.status, 200);

  const [freshA, freshB, freshGlobal] = await Promise.all([
    Notification.findByPk(nA.id),
    Notification.findByPk(nB.id),
    Notification.findByPk(nGlobal.id),
  ]);
  assert.equal(freshA.read, true);
  assert.equal(freshB.read, false);
  assert.equal(freshGlobal.read, false);
});

test('Removing project membership revokes access to that project notifications', async () => {
  const tempUser = await createTestUser('TempNotif', 'Developer');
  const tempToken = signToken(tempUser);

  const membership = await ProjectMember.create({
    projectId: projA.id,
    userId: tempUser.id,
    projectRole: 'Developer',
  });

  const notif = await Notification.create({
    userId: tempUser.id,
    projectId: projA.id,
    category: 'Ticket created',
    title: 'Temp Member Notice',
    message: 'Before removal',
    read: false,
  });
  createdNotificationIds.push(notif.id);

  // While a member: can list Project A notifications
  const beforeList = await fetch(`${baseUrl}/api/users/notifications?projectId=${projA.id}`, {
    headers: authHeaders(tempToken),
  });
  assert.equal(beforeList.status, 200);
  const beforeBody = await beforeList.json();
  assert.ok(beforeBody.notifications.some((n) => n.id === notif.id));

  // Remove Project A membership
  await membership.destroy();

  // After removal: project-scoped list returns 403
  const afterScopedList = await fetch(
    `${baseUrl}/api/users/notifications?projectId=${projA.id}`,
    { headers: authHeaders(tempToken) }
  );
  assert.equal(afterScopedList.status, 403);

  // After removal: unfiltered list excludes Project A notification
  const afterUnfilteredList = await fetch(`${baseUrl}/api/users/notifications`, {
    headers: authHeaders(tempToken),
  });
  assert.equal(afterUnfilteredList.status, 200);
  const afterUnfilteredBody = await afterUnfilteredList.json();
  assert.equal(
    afterUnfilteredBody.notifications.some((n) => n.id === notif.id),
    false
  );

  // After removal: marking that Project A notification read returns 403
  const afterRead = await fetch(`${baseUrl}/api/users/notifications/${notif.id}/read`, {
    method: 'PATCH',
    headers: authHeaders(tempToken),
  });
  assert.equal(afterRead.status, 403);
});
