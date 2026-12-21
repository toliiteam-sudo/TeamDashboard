const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

require('../src/config/loadEnv');

process.env.NODE_ENV = 'test';
process.env.WHATSAPP_ENABLED = 'false';
process.env.MCP_ENABLED = 'true';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-only-ephemeral-jwt-secret-key-0123456789';
process.env.MCP_TOKEN_PEPPER =
  process.env.MCP_TOKEN_PEPPER || 'test-only-mcp-token-pepper-0123456789abcdef';

const app = require('../src/app');
const {
  sequelize,
  User,
  Project,
  ProjectMember,
  Ticket,
  TicketAssignee,
  TicketComment,
  TicketActivityHistory,
  TicketCounter,
  Notification,
  Activity,
  McpCredential,
  McpAuditLog,
  McpIdempotencyKey,
  WhatsappSettings,
  WhatsappOutbox,
  TicketLink,
} = require('../src/models/sql');
const {
  createCredentialRecord,
  generateRawMcpToken,
} = require('../src/middleware/mcpAuth');

let server;
let baseUrl;

const createdUserIds = [];
const createdProjectIds = [];
const createdCredentialIds = [];

let adminUser;
let devUser;
let hetalUser;
let kuldipUser;
let testerUser;
let viewerUser;
let outsiderUser;

let projectA;
let projectB;
let archivedProject;

let adminToken;
let devToken;
let hetalToken;
let testerToken;
let viewerReadWriteToken;
let readOnlyToken;
let projectAScopedToken;
let outsiderToken;
let revokedToken;
let expiredToken;

let adminCred;
let devCred;
let rotatableCred;
let rotatableRawToken;

async function createTestUser(namePrefix, role, additionalRole = null) {
  const suffix = crypto.randomBytes(3).toString('hex');
  const user = await User.create({
    name: `${namePrefix} ${suffix}`,
    email: `mcp-${namePrefix.toLowerCase()}-${suffix}@test.local`,
    passwordHash: 'not-used-in-mcp-test',
    role,
    additionalRole,
    displayRole: additionalRole ? `${role} / ${additionalRole}` : role,
    avatarInitial: namePrefix.charAt(0).toUpperCase(),
    avatarTone: 'blue',
    isActive: true,
  });
  createdUserIds.push(user.id);
  return user;
}

async function createTestProject(name, keyPrefix, creatorId) {
  const key = `${keyPrefix}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const proj = await Project.create({
    name,
    projectKey: key,
    description: `${name} test project`,
    defaultPriority: 'HIGH',
    modulesJson: JSON.stringify(['General', 'Booking', 'Backend']),
    status: 'Active',
    createdById: creatorId,
  });
  createdProjectIds.push(proj.id);
  return proj;
}

async function issueMcpToken(opts) {
  const { credential, rawToken } = await createCredentialRecord(opts);
  createdCredentialIds.push(credential.id);
  return { credential, rawToken };
}

async function mcpPost(token, rpcPayload) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(rpcPayload),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { rawText: text };
  }
  return { status: res.status, headers: res.headers, body: json };
}

async function callTool(token, name, args = {}, id = 1) {
  const resp = await mcpPost(token, {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name,
      arguments: args,
    },
  });
  assert.equal(resp.status, 200, `Expected HTTP 200 from /mcp, got ${resp.status}: ${JSON.stringify(resp.body)}`);
  const result = resp.body.result;
  assert.ok(result, `Expected JSON-RPC result for ${name}, got: ${JSON.stringify(resp.body)}`);
  const textContent = result.content?.[0]?.text || '{}';
  const parsed = JSON.parse(textContent);
  return { isError: Boolean(result.isError), data: parsed, raw: resp.body };
}

test.before(async () => {
  await sequelize.authenticate();

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  adminUser = await createTestUser('McpAdmin', 'Administrator');
  devUser = await createTestUser('McpDev', 'Developer');
  hetalUser = await createTestUser('McpHetal', 'Developer');
  kuldipUser = await createTestUser('McpKuldip', 'Developer');
  testerUser = await createTestUser('McpTester', 'Tester');
  viewerUser = await createTestUser('McpViewer', 'Tester');
  outsiderUser = await createTestUser('McpOutsider', 'Developer');

  projectA = await createTestProject('MCP Alpha', 'MA', adminUser.id);
  projectB = await createTestProject('MCP Beta', 'MB', adminUser.id);
  archivedProject = await createTestProject('MCP Archived', 'MR', adminUser.id);
  await archivedProject.update({ status: 'Archived', archivedAt: new Date() });

  await ProjectMember.bulkCreate([
    { projectId: projectA.id, userId: adminUser.id, projectRole: 'Project Admin', addedById: adminUser.id },
    { projectId: projectA.id, userId: devUser.id, projectRole: 'Developer', addedById: adminUser.id },
    { projectId: projectA.id, userId: hetalUser.id, projectRole: 'Developer', addedById: adminUser.id },
    { projectId: projectA.id, userId: kuldipUser.id, projectRole: 'Developer', addedById: adminUser.id },
    { projectId: projectA.id, userId: testerUser.id, projectRole: 'Tester', addedById: adminUser.id },
    { projectId: projectA.id, userId: viewerUser.id, projectRole: 'Viewer', addedById: adminUser.id },
    { projectId: archivedProject.id, userId: adminUser.id, projectRole: 'Project Admin', addedById: adminUser.id },
    { projectId: archivedProject.id, userId: devUser.id, projectRole: 'Developer', addedById: adminUser.id },
    { projectId: projectB.id, userId: outsiderUser.id, projectRole: 'Developer', addedById: adminUser.id },
  ]);

  ({ credential: adminCred, rawToken: adminToken } = await issueMcpToken({
    userId: adminUser.id,
    name: 'Test Admin Antigravity',
    clientType: 'antigravity',
    scopes: ['read', 'write', 'delete'],
  }));

  ({ credential: devCred, rawToken: devToken } = await issueMcpToken({
    userId: devUser.id,
    name: 'Test Dev OpenCode Mobile',
    clientType: 'opencode-mobile',
    scopes: ['read', 'write'],
    allowedProjectIdentifiers: [projectA.projectKey, archivedProject.projectKey],
  }));

  ({ rawToken: hetalToken } = await issueMcpToken({
    userId: hetalUser.id,
    name: 'Test Hetal Token',
    clientType: 'antigravity',
    scopes: ['read', 'write'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));

  ({ rawToken: testerToken } = await issueMcpToken({
    userId: testerUser.id,
    name: 'Test QA Tester Token',
    clientType: 'other',
    scopes: ['read', 'write'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));

  ({ rawToken: viewerReadWriteToken } = await issueMcpToken({
    userId: viewerUser.id,
    name: 'Test Viewer Token',
    clientType: 'other',
    scopes: ['read', 'write'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));

  ({ rawToken: readOnlyToken } = await issueMcpToken({
    userId: devUser.id,
    name: 'Test Read-Only Scope Token',
    clientType: 'other',
    scopes: ['read'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));

  ({ rawToken: projectAScopedToken } = await issueMcpToken({
    userId: adminUser.id,
    name: 'Test Project-A Scoped Admin Token',
    clientType: 'opencode',
    scopes: ['read', 'write'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));

  ({ rawToken: outsiderToken } = await issueMcpToken({
    userId: outsiderUser.id,
    name: 'Test Outsider Token',
    clientType: 'other',
    scopes: ['read', 'write'],
  }));

  const rev = await issueMcpToken({
    userId: devUser.id,
    name: 'Revoked Token',
    clientType: 'other',
    scopes: ['read'],
  });
  await rev.credential.update({ revokedAt: new Date() });
  revokedToken = rev.rawToken;

  const exp = await issueMcpToken({
    userId: devUser.id,
    name: 'Expired Token',
    clientType: 'other',
    scopes: ['read'],
  });
  await exp.credential.update({ expiresAt: new Date(Date.now() - 60000) });
  expiredToken = exp.rawToken;

  ({ credential: rotatableCred, rawToken: rotatableRawToken } = await issueMcpToken({
    userId: devUser.id,
    name: 'Rotatable Token',
    clientType: 'other',
    scopes: ['read'],
    allowedProjectIdentifiers: [projectA.projectKey],
  }));
});

test.after(async () => {
  try {
    if (createdCredentialIds.length > 0) {
      await McpIdempotencyKey.destroy({ where: { credentialId: createdCredentialIds } });
      await McpAuditLog.destroy({ where: { credentialId: createdCredentialIds } });
      await McpCredential.destroy({ where: { id: createdCredentialIds } });
    }
    if (createdUserIds.length > 0) {
      await McpAuditLog.destroy({ where: { userId: createdUserIds } });
    }

    if (createdProjectIds.length > 0) {
      const tickets = await Ticket.findAll({
        where: { projectId: createdProjectIds },
        attributes: ['id'],
      });
      const ticketIds = tickets.map((t) => t.id);
      if (ticketIds.length > 0) {
        await TicketLink.destroy({
          where: { sourceTicketId: ticketIds },
        }).catch(() => {});
        await TicketLink.destroy({
          where: { targetTicketId: ticketIds },
        }).catch(() => {});
        await TicketComment.destroy({ where: { ticketId: ticketIds } });
        await TicketAssignee.destroy({ where: { ticketId: ticketIds } });
        await TicketActivityHistory.destroy({ where: { ticketId: ticketIds } });
        await Ticket.update({ parentId: null }, { where: { id: ticketIds } });
        await Ticket.destroy({ where: { id: ticketIds } });
      }
      await WhatsappOutbox.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
      await WhatsappSettings.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
      await Notification.destroy({ where: { projectId: createdProjectIds } });
      await Activity.destroy({ where: { projectId: createdProjectIds } });
      for (const pid of createdProjectIds) {
        await TicketCounter.destroy({ where: { counterKey: `project:${pid}:tickets` } });
      }
      await ProjectMember.destroy({ where: { projectId: createdProjectIds } });
      await Project.destroy({ where: { id: createdProjectIds } });
    }

    if (createdUserIds.length > 0) {
      await Notification.destroy({ where: { userId: createdUserIds } });
      await Activity.destroy({ where: { actorId: createdUserIds } });
      await User.destroy({ where: { id: createdUserIds } });
    }
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test('MCP authentication rejects missing, invalid, revoked, expired, and browser JWT tokens', async () => {
  const missingRes = await mcpPost(null, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test', version: '1.0' },
    },
  });
  assert.equal(missingRes.status, 401);

  const invalidRes = await mcpPost('tolii_mcp_definitely_invalid_token', {
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list',
  });
  assert.equal(invalidRes.status, 401);

  const revokedRes = await mcpPost(revokedToken, {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/list',
  });
  assert.equal(revokedRes.status, 401);

  const expiredRes = await mcpPost(expiredToken, {
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/list',
  });
  assert.equal(expiredRes.status, 401);

  // Browser localStorage JWT must NOT work as an MCP credential
  const browserJwt = jwt.sign({ id: adminUser.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const jwtRes = await mcpPost(browserJwt, {
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/list',
  });
  assert.equal(jwtRes.status, 401);
});

test('MCP initialize and tools/list discover all 30 registered TOLII tools over Streamable HTTP', async () => {
  const initRes = await mcpPost(adminToken, {
    jsonrpc: '2.0',
    id: 10,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'Antigravity', version: '1.0' },
    },
  });
  assert.equal(initRes.status, 200);
  assert.equal(initRes.body.result?.serverInfo?.name, 'tolii-team-dashboard-mcp');

  const listRes = await mcpPost(adminToken, {
    jsonrpc: '2.0',
    id: 11,
    method: 'tools/list',
  });
  assert.equal(listRes.status, 200);
  const toolNames = (listRes.body.result?.tools || []).map((t) => t.name);
  assert.equal(toolNames.length, 30);
  for (const expectedTool of [
    'list_projects',
    'get_project',
    'get_project_members',
    'get_project_details',
    'create_ticket',
    'get_ticket',
    'list_tickets',
    'search_tickets',
    'update_ticket',
    'move_ticket',
    'assign_ticket',
    'delete_ticket',
    'get_ticket_history',
    'link_tickets',
    'unlink_tickets',
    'create_story',
    'update_story',
    'get_story',
    'list_stories',
    'create_subtask',
    'get_ticket_hierarchy',
    'add_comment',
    'get_comments',
    'list_team_members',
    'get_member_workload',
    'get_my_tasks',
    'assign_ticket_to_member',
    'get_dashboard_stats',
    'get_project_activity',
    'get_my_notifications',
  ]) {
    assert.ok(toolNames.includes(expectedTool), `Missing tool: ${expectedTool}`);
  }
});

test('Project isolation, credential project allowlist, scope enforcement, and Viewer RBAC', async () => {
  // Project-A scoped admin token cannot access Project B
  const deniedProjB = await callTool(projectAScopedToken, 'get_project', {
    project: projectB.projectKey,
  });
  assert.equal(deniedProjB.isError, true);
  assert.equal(deniedProjB.data.statusCode, 403);

  // Outsider developer cannot access Project A via MCP
  const outsiderAccess = await callTool(outsiderToken, 'list_tickets', {
    project: projectA.projectKey,
  });
  assert.equal(outsiderAccess.isError, true);
  assert.equal(outsiderAccess.data.statusCode, 403);

  // Read-only credential cannot call create_ticket
  const readOnlyCreate = await callTool(readOnlyToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Should fail on read-only scope',
    description: 'Scope should reject write',
  });
  assert.equal(readOnlyCreate.isError, true);
  assert.equal(readOnlyCreate.data.statusCode, 403);

  // Viewer project member can read projectA but cannot create tickets
  const viewerList = await callTool(viewerReadWriteToken, 'list_tickets', {
    project: projectA.projectKey,
  });
  assert.equal(viewerList.isError, false);

  const viewerCreate = await callTool(viewerReadWriteToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Viewer blocked write',
    description: 'Viewer role should be 403',
  });
  assert.equal(viewerCreate.isError, true);
  assert.equal(viewerCreate.data.statusCode, 403);
});

test('Acceptance Flow 1 & 2, idempotency, workflow transitions, hierarchy, comments, links, archive guard, delete confirm, and rotation', async () => {
  // 1. Acceptance Scenario 1 (Antigravity): Create high priority Bug assigned to Hetal
  const idemCreateKey = `create-bug-${crypto.randomBytes(6).toString('hex')}`;
  const bugCreate1 = await callTool(adminToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Login crash on Android 15',
    description: 'High priority bug triggered on startup.',
    type: 'Bug',
    priority: 'HIGH',
    module: 'Booking',
    assignees: ['McpHetal'],
    idempotencyKey: idemCreateKey,
  });
  assert.equal(bugCreate1.isError, false);
  assert.equal(bugCreate1.data.created, true);
  const bugCode = bugCreate1.data.ticketId;
  assert.ok(bugCode.startsWith(`${projectA.projectKey}-`));
  assert.equal(bugCreate1.data.ticket.assignees[0].id, hetalUser.id);
  assert.ok(bugCreate1.data.ticket.dashboardUrl.endsWith(`/tickets/${bugCode}`));

  // Retry exact same idempotencyKey -> returns cached response without duplicate DB row
  const bugCreateRetry = await callTool(adminToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Login crash on Android 15',
    description: 'High priority bug triggered on startup.',
    type: 'Bug',
    priority: 'HIGH',
    module: 'Booking',
    assignees: ['McpHetal'],
    idempotencyKey: idemCreateKey,
  });
  assert.equal(bugCreateRetry.isError, false);
  assert.equal(bugCreateRetry.data.idempotentReplay, true);
  assert.equal(bugCreateRetry.data.ticketId, bugCode);

  const countSameTitle = await Ticket.count({
    where: { projectId: projectA.id, title: 'Login crash on Android 15' },
  });
  assert.equal(countSameTitle, 1);

  // Move to IN PROGRESS: unassigned developer (devUser) MUST be blocked (403)
  const devUnauthorizedMove = await callTool(devToken, 'move_ticket', {
    ticketId: bugCode,
    status: 'IN PROGRESS',
  });
  assert.equal(devUnauthorizedMove.isError, true);
  assert.equal(devUnauthorizedMove.data.statusCode, 403);

  // Hetal (assigned developer) moves TODO -> IN PROGRESS -> DONE
  const hetalMoveInProgress = await callTool(hetalToken, 'move_ticket', {
    ticketId: bugCode,
    status: 'IN PROGRESS',
  });
  assert.equal(hetalMoveInProgress.isError, false);
  assert.equal(hetalMoveInProgress.data.status, 'IN PROGRESS');

  const hetalMoveDone = await callTool(hetalToken, 'move_ticket', {
    ticketId: bugCode,
    status: 'DONE',
  });
  assert.equal(hetalMoveDone.isError, false);
  assert.equal(hetalMoveDone.data.status, 'DONE');

  // Hetal cannot QA verify (403); Tester CAN verify
  const hetalVerifyDenied = await callTool(hetalToken, 'move_ticket', {
    ticketId: bugCode,
    status: 'VERIFIED',
  });
  assert.equal(hetalVerifyDenied.isError, true);
  assert.equal(hetalVerifyDenied.data.statusCode, 403);

  const testerVerify = await callTool(testerToken, 'move_ticket', {
    ticketId: bugCode,
    status: 'VERIFIED',
  });
  assert.equal(testerVerify.isError, false);
  assert.equal(testerVerify.data.status, 'VERIFIED');

  // 2. Acceptance Scenario 2 (OpenCode Mobile): Feature ticket + Kuldip + comment
  const featureRes = await callTool(devToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Add push notification support',
    description: 'Implement FCM push notification pipeline for mobile clients.',
    type: 'Feature',
    priority: 'HIGH',
    assignees: ['McpKuldip'],
  });
  assert.equal(featureRes.isError, false);
  const featureCode = featureRes.data.ticketId;
  assert.equal(featureRes.data.ticket.assignees[0].id, kuldipUser.id);

  const commentRes = await callTool(devToken, 'add_comment', {
    ticketId: featureCode,
    text: `Initial development is planned @${hetalUser.name}`,
  });
  assert.equal(commentRes.isError, false);
  assert.equal(commentRes.data.replyCount, 1);

  const commentsRead = await callTool(devToken, 'get_comments', { ticketId: featureCode });
  assert.equal(commentsRead.isError, false);
  assert.equal(commentsRead.data.total, 1);

  // Verify DB persistence: mention notification + activity history
  const dbFeature = await Ticket.findOne({ where: { ticketId: featureCode } });
  const mentionNotifs = await Notification.count({
    where: { projectId: projectA.id, userId: hetalUser.id, ticketCode: featureCode },
  });
  assert.ok(mentionNotifs >= 1, 'Expected @mention notification in DB');

  // 3. Search, Update, Assign to Member, History, Links
  const searchRes = await callTool(devToken, 'search_tickets', {
    project: projectA.projectKey,
    query: 'push notification',
  });
  assert.equal(searchRes.isError, false);
  assert.ok(searchRes.data.tickets.some((t) => t.ticketId === featureCode));

  const updateRes = await callTool(devToken, 'update_ticket', {
    ticketId: featureCode,
    priority: 'CRITICAL',
  });
  assert.equal(updateRes.isError, false);
  assert.equal(updateRes.data.ticket.priority, 'CRITICAL');

  const assignRes = await callTool(devToken, 'assign_ticket_to_member', {
    ticketId: featureCode,
    member: hetalUser.id,
    mode: 'add',
  });
  assert.equal(assignRes.isError, false);
  assert.equal(assignRes.data.assignees.length, 2);

  const historyRes = await callTool(devToken, 'get_ticket_history', { ticketId: featureCode });
  assert.equal(historyRes.isError, false);
  assert.ok(historyRes.data.history.length >= 2);

  const linkRes = await callTool(devToken, 'link_tickets', {
    sourceTicketId: featureCode,
    targetTicketId: bugCode,
    linkType: 'relates_to',
  });
  assert.equal(linkRes.isError, false);
  const linkId = linkRes.data.links[0].id;

  const unlinkWithoutConfirm = await callTool(adminToken, 'unlink_tickets', {
    ticketId: featureCode,
    linkId,
    confirm: false,
  });
  assert.equal(unlinkWithoutConfirm.isError, true);

  const unlinkConfirmed = await callTool(adminToken, 'unlink_tickets', {
    ticketId: featureCode,
    linkId,
    confirm: true,
  });
  assert.equal(unlinkConfirmed.isError, false);
  assert.equal(unlinkConfirmed.data.unlinked, true);

  // 4. Story & Hierarchy: Epic -> Story -> Subtask
  const epicRes = await callTool(adminToken, 'create_ticket', {
    project: projectA.projectKey,
    title: 'Mobile Push Epic',
    description: 'Parent epic for notifications',
    type: 'Epic',
    priority: 'HIGH',
  });
  assert.equal(epicRes.isError, false);
  const epicCode = epicRes.data.ticketId;

  const storyRes = await callTool(devToken, 'create_story', {
    project: projectA.projectKey,
    title: 'Push Token Registration Story',
    description: 'Register device push tokens on login',
    parentEpicId: epicCode,
  });
  assert.equal(storyRes.isError, false);
  const storyCode = storyRes.data.ticketId;

  const updateStoryRes = await callTool(devToken, 'update_story', {
    ticketId: storyCode,
    priority: 'HIGH',
  });
  assert.equal(updateStoryRes.isError, false);
  assert.equal(updateStoryRes.data.story.priority, 'HIGH');

  const storiesList = await callTool(devToken, 'list_stories', { project: projectA.projectKey });
  assert.equal(storiesList.isError, false);
  assert.ok(storiesList.data.stories.some((s) => s.ticketId === storyCode));

  const subtaskRes = await callTool(devToken, 'create_subtask', {
    parentTicketId: storyCode,
    title: 'Android token endpoint',
    description: 'Store Android registration token in DB',
  });
  assert.equal(subtaskRes.isError, false);
  const subtaskCode = subtaskRes.data.ticketId;

  const treeRes = await callTool(devToken, 'get_ticket_hierarchy', { ticketId: subtaskCode });
  assert.equal(treeRes.isError, false);
  assert.equal(treeRes.data.rootTicketId, epicCode);
  assert.equal(treeRes.data.hierarchy.children[0].ticketId, storyCode);
  assert.equal(treeRes.data.hierarchy.children[0].children[0].ticketId, subtaskCode);

  // 5. Team & Dashboard Tools
  const statsRes = await callTool(devToken, 'get_dashboard_stats', { project: projectA.projectKey });
  assert.equal(statsRes.isError, false);
  assert.ok(statsRes.data.kpis.total >= 4);

  const activityRes = await callTool(devToken, 'get_project_activity', { project: projectA.projectKey });
  assert.equal(activityRes.isError, false);
  assert.ok(activityRes.data.recentActivities.length >= 1);

  const workloadRes = await callTool(devToken, 'get_member_workload', { project: projectA.projectKey });
  assert.equal(workloadRes.isError, false);
  assert.ok(workloadRes.data.members.length >= 5);

  const hetalTasksRes = await callTool(hetalToken, 'get_my_tasks', { project: projectA.projectKey });
  assert.equal(hetalTasksRes.isError, false);
  assert.ok(hetalTasksRes.data.tasks.some((t) => t.ticketId === featureCode));

  const hetalNotifsRes = await callTool(hetalToken, 'get_my_notifications', { project: projectA.projectKey });
  assert.equal(hetalNotifsRes.isError, false);
  assert.ok(hetalNotifsRes.data.notifications.length >= 1);

  // 6. Archived Project mutation rejection (409)
  const archivedCreate = await callTool(devToken, 'create_ticket', {
    project: archivedProject.projectKey,
    title: 'Cannot create in archived',
    description: 'Should return 409',
  });
  assert.equal(archivedCreate.isError, true);
  assert.equal(archivedCreate.data.statusCode, 409);

  // 7. Delete confirmation & scope/role protection
  const deleteWithoutConfirm = await callTool(adminToken, 'delete_ticket', {
    ticketId: subtaskCode,
    confirm: false,
  });
  assert.equal(deleteWithoutConfirm.isError, true);
  assert.equal(deleteWithoutConfirm.data.statusCode, 400);

  const deleteByDevDenied = await callTool(devToken, 'delete_ticket', {
    ticketId: subtaskCode,
    confirm: true,
  });
  assert.equal(deleteByDevDenied.isError, true);
  assert.equal(deleteByDevDenied.data.statusCode, 403);

  const deleteConfirmed = await callTool(adminToken, 'delete_ticket', {
    ticketId: subtaskCode,
    confirm: true,
  });
  assert.equal(deleteConfirmed.isError, false);
  assert.equal(deleteConfirmed.data.deleted, true);

  // 8. Token rotation invalidates previous secret & audit logs exist in MySQL
  const rotated = generateRawMcpToken();
  await rotatableCred.update({
    tokenPrefix: rotated.tokenPrefix,
    tokenHash: rotated.tokenHash,
  });

  const oldUse = await mcpPost(rotatableRawToken, { jsonrpc: '2.0', id: 91, method: 'tools/list' });
  assert.equal(oldUse.status, 401);

  const newUse = await mcpPost(rotated.rawToken, { jsonrpc: '2.0', id: 92, method: 'tools/list' });
  assert.equal(newUse.status, 200);

  const auditCount = await McpAuditLog.count({
    where: { credentialId: adminCred.id, status: 'success' },
  });
  assert.ok(auditCount >= 3, 'Expected McpAuditLog records for admin credential');
});
