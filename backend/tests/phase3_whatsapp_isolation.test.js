const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

require('../src/config/loadEnv');

process.env.NODE_ENV = 'test';
process.env.WHATSAPP_ENABLED = 'true';
process.env.WHATSAPP_SEND_INTERVAL_MS = '0';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-only-ephemeral-jwt-secret-key-0123456789';
process.env.WHATSAPP_AUTH_SECRET =
  process.env.WHATSAPP_AUTH_SECRET || 'test-only-whatsapp-auth-secret-0123456789abcdef';

const app = require('../src/app');
const {
  sequelize,
  User,
  Project,
  ProjectMember,
  Ticket,
  TicketCounter,
  WhatsappSettings,
  WhatsappAuthCred,
  WhatsappOutbox,
} = require('../src/models/sql');
const whatsappService = require('../src/services/whatsappService');
const {
  enqueueWhatsappEvent,
  processPendingOutbox,
} = require('../src/services/whatsappOutboxService');

let server;
let baseUrl;

let globalAdmin;
let projAdminA;
let projAdminB;
let viewerA;
let devA;

let gaToken;
let paAToken;
let paBToken;
let viewerAToken;
let devAToken;

let projA;
let projB;
let ticketA;
let ticketB;

const sentMessages = [];
let failNextForJid = null;

const GROUP_A_JID = '120363000000000001@g.us';
const GROUP_B_JID = '120363000000000002@g.us';

const createdUserIds = [];
const createdProjectIds = [];
const createdTicketIds = [];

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

async function createTestUser(prefix, role = 'Developer') {
  const suffix = crypto.randomBytes(4).toString('hex');
  const user = await User.create({
    name: `${prefix}${suffix}`,
    email: `p34-${prefix.toLowerCase()}-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
    role,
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

  globalAdmin = await createTestUser('GA34', 'Administrator');
  projAdminA = await createTestUser('PAA34', 'Developer');
  projAdminB = await createTestUser('PAB34', 'Developer');
  viewerA = await createTestUser('ViewA34', 'Developer');
  devA = await createTestUser('DevA34', 'Developer');

  gaToken = signToken(globalAdmin);
  paAToken = signToken(projAdminA);
  paBToken = signToken(projAdminB);
  viewerAToken = signToken(viewerA);
  devAToken = signToken(devA);

  const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
  projA = await Project.create({
    projectKey: `WA${suf}`,
    name: `WA Alpha ${suf}`,
    status: 'Active',
    defaultPriority: 'HIGH',
    createdById: globalAdmin.id,
  });
  projB = await Project.create({
    projectKey: `WB${suf}`,
    name: `WA Beta ${suf}`,
    status: 'Active',
    defaultPriority: 'MEDIUM',
    createdById: globalAdmin.id,
  });
  createdProjectIds.push(projA.id, projB.id);

  await ProjectMember.bulkCreate([
    { projectId: projA.id, userId: projAdminA.id, projectRole: 'Project Admin' },
    { projectId: projA.id, userId: viewerA.id, projectRole: 'Viewer' },
    { projectId: projA.id, userId: devA.id, projectRole: 'Developer' },
    { projectId: projB.id, userId: projAdminB.id, projectRole: 'Project Admin' },
  ]);

  ticketA = await Ticket.create({
    projectId: projA.id,
    ticketId: `${projA.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Alpha WA Ticket',
    description: '<p>Alpha</p>',
    reporterId: projAdminA.id,
  });
  ticketB = await Ticket.create({
    projectId: projB.id,
    ticketId: `${projB.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Beta WA Ticket',
    description: '<p>Beta</p>',
    reporterId: projAdminB.id,
  });
  createdTicketIds.push(ticketA.id, ticketB.id);

  whatsappService.setTestTransport({
    phone: '919999900000',
    name: 'Tolii Shared Bot',
    listGroups: async () => [
      { jid: GROUP_A_JID, subject: 'Project A Updates', participantCount: 4 },
      { jid: GROUP_B_JID, subject: 'Project B Updates', participantCount: 4 },
    ],
    sendGroupMessage: async (jid, text, mentions = []) => {
      if (failNextForJid && jid === failNextForJid) {
        throw new Error(`Simulated failure for ${jid}`);
      }
      const id = `wa-p34-${sentMessages.length + 1}`;
      sentMessages.push({ jid, text, mentions, id });
      return { key: { id } };
    },
  });
  await whatsappService.connect();

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await whatsappService.disconnect({ clearAuth: false }).catch(() => {});
  whatsappService.setTestTransport(null);
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (createdProjectIds.length > 0) {
    await WhatsappOutbox.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await WhatsappSettings.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    if (createdTicketIds.length > 0) {
      await Ticket.destroy({ where: { id: createdTicketIds } }).catch(() => {});
    }
    await ProjectMember.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await TicketCounter.destroy({
      where: { counterKey: createdProjectIds.map((id) => `project:${id}:tickets`) },
    }).catch(() => {});
    await Project.destroy({ where: { id: createdProjectIds } }).catch(() => {});
  }
  if (createdUserIds.length > 0) {
    await User.destroy({ where: { id: createdUserIds } }).catch(() => {});
  }
});

test('WhatsApp project context, RBAC, and shared Baileys session protection', async () => {
  // Missing project context -> 400
  const missingStatus = await fetch(`${baseUrl}/api/whatsapp/status`, {
    headers: authHeaders(paAToken),
  });
  assert.equal(missingStatus.status, 400);

  const missingConfig = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(paAToken),
    body: JSON.stringify({ isEnabled: false }),
  });
  assert.equal(missingConfig.status, 400);

  const missingTest = await fetch(`${baseUrl}/api/whatsapp/test`, {
    method: 'POST',
    headers: authHeaders(paAToken),
    body: JSON.stringify({ groupJid: GROUP_A_JID }),
  });
  assert.equal(missingTest.status, 400);

  // Project A Project Admin CANNOT read or modify Project B settings (403)
  const crossStatus = await fetch(`${baseUrl}/api/whatsapp/status`, {
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projB.id) }),
  });
  assert.equal(crossStatus.status, 403);

  const crossConfig = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({ selectedGroupJid: GROUP_A_JID }),
  });
  assert.equal(crossConfig.status, 403);

  // Viewer & Developer CANNOT read/modify project WhatsApp settings (403)
  for (const tok of [viewerAToken, devAToken]) {
    const rStatus = await fetch(`${baseUrl}/api/whatsapp/status`, {
      headers: authHeaders(tok, { 'X-Project-Id': String(projA.id) }),
    });
    assert.equal(rStatus.status, 403);

    const rConfig = await fetch(`${baseUrl}/api/whatsapp/config`, {
      method: 'PATCH',
      headers: authHeaders(tok, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({ selectedGroupJid: GROUP_A_JID }),
    });
    assert.equal(rConfig.status, 403);
  }

  // Shared Baileys connection/groups endpoints remain Global Admin only (403 for Project Admin & Viewer)
  for (const tok of [paAToken, viewerAToken]) {
    const gGroups = await fetch(`${baseUrl}/api/whatsapp/groups`, {
      headers: authHeaders(tok),
    });
    assert.equal(gGroups.status, 403);

    const gConn = await fetch(`${baseUrl}/api/whatsapp/connect`, {
      method: 'POST',
      headers: authHeaders(tok),
    });
    assert.equal(gConn.status, 403);

    const gDisc = await fetch(`${baseUrl}/api/whatsapp/disconnect`, {
      method: 'POST',
      headers: authHeaders(tok),
    });
    assert.equal(gDisc.status, 403);
  }

  // Global Admin CAN list groups from shared Baileys session (200)
  const gaGroups = await fetch(`${baseUrl}/api/whatsapp/groups`, {
    headers: authHeaders(gaToken),
  });
  assert.equal(gaGroups.status, 200);
  assert.equal((await gaGroups.json()).groups.length, 2);
});

test('Project WhatsApp settings, outbox isolation, retry/failure isolation, and cross-project fail-closed', async () => {
  const authCredsBefore = await WhatsappAuthCred.count();

  // Configure & verify Project A -> GROUP_A_JID, Project B -> GROUP_B_JID
  const testA = await fetch(`${baseUrl}/api/whatsapp/test`, {
    method: 'POST',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({ groupJid: GROUP_A_JID, groupName: 'Project A Updates' }),
  });
  assert.equal(testA.status, 200);

  const testB = await fetch(`${baseUrl}/api/whatsapp/test`, {
    method: 'POST',
    headers: authHeaders(paBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({ groupJid: GROUP_B_JID, groupName: 'Project B Updates' }),
  });
  assert.equal(testB.status, 200);

  const enableA = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({ isEnabled: true }),
  });
  assert.equal(enableA.status, 200);

  const enableB = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(paBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({ isEnabled: true }),
  });
  assert.equal(enableB.status, 200);

  // Shared auth creds untouched
  assert.equal(await WhatsappAuthCred.count(), authCredsBefore);

  // Cross-project enqueue attempt (ticketB passed with projA.id) MUST fail closed (null)
  const mismatched = await enqueueWhatsappEvent({
    projectId: projA.id,
    eventKey: `mismatch:${crypto.randomBytes(4).toString('hex')}`,
    eventType: 'TICKET_CREATED',
    toggleKey: 'notifyCreated',
    ticketId: ticketB.id,
    ticketCode: ticketB.ticketId,
    actorId: projAdminA.id,
    messageText: 'Should never enqueue',
    trigger: false,
  });
  assert.equal(mismatched, null);

  // Enqueue valid events for Project A and Project B; simulate failure ONLY for GROUP_B_JID
  failNextForJid = GROUP_B_JID;
  const outA = await enqueueWhatsappEvent({
    projectId: projA.id,
    eventKey: `p34a:${crypto.randomBytes(4).toString('hex')}`,
    eventType: 'TICKET_CREATED',
    toggleKey: 'notifyCreated',
    ticketId: ticketA.id,
    ticketCode: ticketA.ticketId,
    actorId: projAdminA.id,
    messageText: 'Project A Ticket Created',
    trigger: false,
  });
  const outB = await enqueueWhatsappEvent({
    projectId: projB.id,
    eventKey: `p34b:${crypto.randomBytes(4).toString('hex')}`,
    eventType: 'TICKET_CREATED',
    toggleKey: 'notifyCreated',
    ticketId: ticketB.id,
    ticketCode: ticketB.ticketId,
    actorId: projAdminB.id,
    messageText: 'Project B Ticket Created',
    trigger: false,
  });
  assert.ok(outA);
  assert.ok(outB);

  await processPendingOutbox();
  failNextForJid = null;

  const freshA = await WhatsappOutbox.findByPk(outA.id);
  const freshB = await WhatsappOutbox.findByPk(outB.id);
  assert.equal(freshA.status, 'sent');
  assert.equal(freshA.targetJid, GROUP_A_JID);
  assert.equal(freshB.status, 'pending'); // failed once, scheduled for retry
  assert.equal(freshB.attempts, 1);
  assert.equal(freshB.targetJid, GROUP_B_JID);

  // Outbox status summaries are strictly isolated per project
  const [statusA, statusB] = await Promise.all([
    fetch(`${baseUrl}/api/whatsapp/status`, {
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    }),
    fetch(`${baseUrl}/api/whatsapp/status`, {
      headers: authHeaders(paBToken, { 'X-Project-Id': String(projB.id) }),
    }),
  ]);
  const jsonA = await statusA.json();
  const jsonB = await statusB.json();

  assert.equal(jsonA.settings.selectedGroupJid, GROUP_A_JID);
  assert.ok(jsonA.outbox.recent.every((r) => r.projectId === projA.id));
  assert.equal(jsonA.outbox.recent.some((r) => r.id === outB.id), false);

  assert.equal(jsonB.settings.selectedGroupJid, GROUP_B_JID);
  assert.ok(jsonB.outbox.recent.every((r) => r.projectId === projB.id));
  assert.equal(jsonB.outbox.recent.some((r) => r.id === outA.id), false);

  // Project A Project Admin CANNOT retry Project B's outbox item (403)
  const crossRetry = await fetch(`${baseUrl}/api/whatsapp/outbox/${outB.id}/retry`, {
    method: 'POST',
    headers: authHeaders(paAToken),
  });
  assert.equal(crossRetry.status, 403);

  // Conflicting X-Project-Id header on retry rejected (403)
  const conflictRetry = await fetch(`${baseUrl}/api/whatsapp/outbox/${outB.id}/retry`, {
    method: 'POST',
    headers: authHeaders(gaToken, { 'X-Project-Id': String(projA.id) }),
  });
  assert.equal(conflictRetry.status, 403);

  // Project B Project Admin CAN retry their own outbox item (200) without affecting Project A
  const validRetry = await fetch(`${baseUrl}/api/whatsapp/outbox/${outB.id}/retry`, {
    method: 'POST',
    headers: authHeaders(paBToken),
  });
  assert.equal(validRetry.status, 200);
});

test('Archived project blocks WhatsApp config/test/retry (409) and refuses enqueueing', async () => {
  const outA = await enqueueWhatsappEvent({
    projectId: projA.id,
    eventKey: `p34arch:${crypto.randomBytes(4).toString('hex')}`,
    eventType: 'TICKET_UPDATED',
    toggleKey: 'notifyUpdated',
    ticketId: ticketA.id,
    ticketCode: ticketA.ticketId,
    actorId: projAdminA.id,
    messageText: 'Before archive',
    trigger: false,
  });
  assert.ok(outA);

  await projA.update({ status: 'Archived', archivedAt: new Date() });
  try {
    // Status remains readable (200)
    const archStatus = await fetch(`${baseUrl}/api/whatsapp/status`, {
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    });
    assert.equal(archStatus.status, 200);

    // Config, Test, Retry -> 409
    const archConfig = await fetch(`${baseUrl}/api/whatsapp/config`, {
      method: 'PATCH',
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({ isEnabled: false }),
    });
    assert.equal(archConfig.status, 409);

    const archTest = await fetch(`${baseUrl}/api/whatsapp/test`, {
      method: 'POST',
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({ groupJid: GROUP_A_JID }),
    });
    assert.equal(archTest.status, 409);

    const archRetry = await fetch(`${baseUrl}/api/whatsapp/outbox/${outA.id}/retry`, {
      method: 'POST',
      headers: authHeaders(paAToken),
    });
    assert.equal(archRetry.status, 409);

    // Enqueue refuses archived project (null)
    const archEnqueue = await enqueueWhatsappEvent({
      projectId: projA.id,
      eventKey: `p34arch-blocked:${crypto.randomBytes(4).toString('hex')}`,
      eventType: 'TICKET_UPDATED',
      toggleKey: 'notifyUpdated',
      ticketId: ticketA.id,
      ticketCode: ticketA.ticketId,
      actorId: projAdminA.id,
      messageText: 'Should be blocked',
      trigger: false,
    });
    assert.equal(archEnqueue, null);
  } finally {
    await projA.update({ status: 'Active', archivedAt: null });
  }
});
