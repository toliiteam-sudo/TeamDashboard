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
  Release,
  Activity,
  Notification,
  WhatsappSettings,
  WhatsappAuthCred,
  WhatsappAuthKey,
  WhatsappOutbox,
} = require('../src/models/sql');
const whatsappService = require('../src/services/whatsappService');
const {
  encryptPayload,
  decryptPayload,
  useMysqlAuthState,
  clearMysqlAuthState,
} = require('../src/services/whatsappAuthState');
const {
  processPendingOutbox,
  enqueueWhatsappEvent,
} = require('../src/services/whatsappOutboxService');
const { deleteStoredFiles } = require('../src/services/objectStorage');

let server;
let baseUrl;
let adminUser;
let devUser;
let testerUser;
let adminToken;
let devToken;
let testerToken;

let initialCounterSeq = null;
let hadInitialCounterRow = false;
let initialWaSettingsSnapshot = null;
let toliiProjectId = null;
let toliiCounterKey = 'tickets';

const createdTicketIds = [];
const createdReleaseIds = [];
const createdUserIds = [];
const createdOutboxIds = [];
const createdUploadedFiles = [];
const sentMessages = [];
let shouldFailSend = false;

const TARGET_GROUP_JID = '120363999888777666@g.us';
const TARGET_GROUP_NAME = 'Tolii dashboard updates 🖥️';
const ALT_GROUP_JID = '120363111222333444@g.us';

function authHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(toliiProjectId ? { 'X-Project-Id': String(toliiProjectId) } : {}),
    ...extra,
  };
}

test.before(async () => {
  await sequelize.authenticate();

  const toliiProject = await Project.findOne({ where: { projectKey: 'TOLII' } });
  if (toliiProject) {
    toliiProjectId = toliiProject.id;
    toliiCounterKey = `project:${toliiProject.id}:tickets`;
  }

  const counterRow = await TicketCounter.findByPk(toliiCounterKey);
  if (counterRow) {
    hadInitialCounterRow = true;
    initialCounterSeq = Number(counterRow.lastSequence);
  }

  const existingSettings = await WhatsappSettings.findOne({
    where: { settingKey: 'default' },
  });
  if (existingSettings) {
    initialWaSettingsSnapshot = existingSettings.toJSON();
  }

  const suffix = crypto.randomBytes(4).toString('hex');
  adminUser = await User.create({
    name: `WA Test Admin ${suffix}`,
    email: `wa-admin-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
    role: 'Administrator',
    displayRole: 'Administrator',
    avatarInitial: 'A',
    avatarTone: 'blue',
    isActive: true,
  });
  devUser = await User.create({
    name: `Kuldip ${suffix}`,
    email: `wa-dev-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
    role: 'Developer',
    displayRole: 'Team Member / Developer',
    avatarInitial: 'K',
    avatarTone: 'green',
    whatsappPhone: '919876543210',
    isActive: true,
  });
  testerUser = await User.create({
    name: `QA Tester ${suffix}`,
    email: `wa-qa-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
    role: 'Tester',
    displayRole: 'Team Member / Tester',
    avatarInitial: 'Q',
    avatarTone: 'purple',
    isActive: true,
  });

  createdUserIds.push(adminUser.id, devUser.id, testerUser.id);
  if (toliiProjectId) {
    await ProjectMember.bulkCreate([
      { projectId: toliiProjectId, userId: adminUser.id, projectRole: 'Project Admin' },
      { projectId: toliiProjectId, userId: devUser.id, projectRole: 'Developer' },
      { projectId: toliiProjectId, userId: testerUser.id, projectRole: 'Tester' },
    ]);
  }
  adminToken = jwt.sign({ id: adminUser.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  devToken = jwt.sign({ id: devUser.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  testerToken = jwt.sign({ id: testerUser.id }, process.env.JWT_SECRET, { expiresIn: '1h' });

  whatsappService.setTestTransport({
    phone: '919999900000',
    name: 'Tolii Bot',
    listGroups: async () => [
      { jid: ALT_GROUP_JID, subject: 'Other Team Group', participantCount: 5 },
      { jid: TARGET_GROUP_JID, subject: TARGET_GROUP_NAME, participantCount: 3 },
    ],
    sendGroupMessage: async (jid, text, mentions = []) => {
      if (shouldFailSend) {
        throw new Error('Simulated WhatsApp socket disconnect');
      }
      const id = `wa-test-${sentMessages.length + 1}`;
      sentMessages.push({ jid, text, mentions, id });
      return { key: { id } };
    },
  });

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  try {
    whatsappService.setTestTransport(null);

    if (createdOutboxIds.length > 0) {
      await WhatsappOutbox.destroy({ where: { id: createdOutboxIds } }).catch(() => {});
    }
    if (createdUploadedFiles.length > 0) {
      await deleteStoredFiles(createdUploadedFiles).catch(() => {});
    }
    if (createdTicketIds.length > 0) {
      await WhatsappOutbox.destroy({ where: { ticketId: createdTicketIds } }).catch(() => {});
      await Activity.destroy({ where: { ticketRefId: createdTicketIds } }).catch(() => {});
      await Ticket.destroy({ where: { id: createdTicketIds } }).catch(() => {});
    }
    if (createdReleaseIds.length > 0) {
      await Release.destroy({ where: { id: createdReleaseIds } }).catch(() => {});
    }
    if (createdUserIds.length > 0) {
      await ProjectMember.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await Notification.destroy({ where: { userId: createdUserIds } }).catch(() => {});
      await Notification.destroy({ where: { actorId: createdUserIds } }).catch(() => {});
      await Activity.destroy({ where: { actorId: createdUserIds } }).catch(() => {});
      await User.destroy({ where: { id: createdUserIds } }).catch(() => {});
    }

    await clearMysqlAuthState('test_session_unit').catch(() => {});
    await WhatsappAuthCred.destroy({ where: { sessionId: 'test_session_unit' } }).catch(() => {});
    await WhatsappAuthKey.destroy({ where: { sessionId: 'test_session_unit' } }).catch(() => {});

    if (hadInitialCounterRow) {
      await TicketCounter.update(
        { lastSequence: initialCounterSeq },
        { where: { counterKey: toliiCounterKey } }
      ).catch(() => {});
    }
    if (toliiProjectId) {
      await TicketCounter.destroy({
        where: { counterKey: `project:${toliiProjectId}:releases` },
      }).catch(() => {});
    }

    if (initialWaSettingsSnapshot) {
      const { id, createdAt, updatedAt, ...rest } = initialWaSettingsSnapshot;
      await WhatsappSettings.update(rest, { where: { settingKey: 'default' } }).catch(() => {});
    } else {
      await WhatsappSettings.destroy({ where: { settingKey: 'default' } }).catch(() => {});
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await sequelize.close().catch(() => {});
  }
});

test('AES-256-GCM encryption and MySQL auth state persist and revive Signal buffers', async () => {
  const sample = JSON.stringify({ secret: 'top-secret-key-material' });
  const encrypted = encryptPayload(sample);
  assert.ok(encrypted.startsWith('enc:v1:'));
  assert.ok(!encrypted.includes('top-secret-key-material'));
  assert.equal(decryptPayload(encrypted), sample);

  const baileys = await import('@whiskeysockets/baileys');

  await clearMysqlAuthState('test_session_unit');
  const auth = await useMysqlAuthState(baileys, 'test_session_unit');
  assert.ok(auth.state.creds.registrationId);
  assert.ok(Buffer.isBuffer(auth.state.creds.noiseKey.private));

  await auth.state.keys.set({
    'pre-key': { '1': { keyPair: Buffer.from('xyz') } },
  });
  const loaded = await auth.state.keys.get('pre-key', ['1']);
  assert.ok(Buffer.isBuffer(loaded['1'].keyPair));
  assert.equal(loaded['1'].keyPair.toString(), 'xyz');

  await auth.state.keys.set({ 'pre-key': { '1': null } });
  const afterDelete = await auth.state.keys.get('pre-key', ['1']);
  assert.equal(afterDelete['1'], undefined);
});

test('WhatsApp routes enforce Administrator RBAC and regular settings never leak WhatsApp info', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/whatsapp/status`);
  assert.equal(unauthRes.status, 401);

  for (const token of [devToken, testerToken]) {
    const forbiddenStatus = await fetch(`${baseUrl}/api/whatsapp/status`, {
      headers: authHeaders(token),
    });
    assert.equal(forbiddenStatus.status, 403);

    const forbiddenGroups = await fetch(`${baseUrl}/api/whatsapp/groups`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(forbiddenGroups.status, 403);
  }

  const regularSettingsRes = await fetch(`${baseUrl}/api/settings`, {
    headers: { Authorization: `Bearer ${devToken}` },
  });
  assert.equal(regularSettingsRes.status, 200);
  const regularJson = await regularSettingsRes.json();
  assert.equal(regularJson.settings.selectedGroupJid, undefined);
  assert.equal(regularJson.settings.qrDataUrl, undefined);

  const adminStatusRes = await fetch(`${baseUrl}/api/whatsapp/status`, {
    headers: authHeaders(adminToken),
  });
  assert.equal(adminStatusRes.status, 200);
});

test('Group selection + Test Message verification gate prevents premature automatic messages', async () => {
  await WhatsappSettings.destroy({ where: { settingKey: 'default' } });

  const connectRes = await fetch(`${baseUrl}/api/whatsapp/connect`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(connectRes.status, 200);
  const connectData = await connectRes.json();
  assert.equal(connectData.runtime.isConnected, true);

  const groupsRes = await fetch(`${baseUrl}/api/whatsapp/groups`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(groupsRes.status, 200);
  const { groups } = await groupsRes.json();
  const target = groups.find((g) => g.subject === TARGET_GROUP_NAME);
  assert.ok(target, 'Expected exact group with emoji to appear in fetched groups');
  assert.equal(target.participantCount, 3);

  // Attempting to enable before selecting group and testing must fail
  const prematureEnable = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ isEnabled: true }),
  });
  assert.equal(prematureEnable.status, 400);

  // Select & save exact group without testing yet -> must keep isEnabled = false
  const saveGroupRes = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      selectedGroupJid: target.jid,
      selectedGroupName: target.subject,
    }),
  });
  assert.equal(saveGroupRes.status, 200);
  const savedConfig = await saveGroupRes.json();
  assert.equal(savedConfig.settings.selectedGroupJid, TARGET_GROUP_JID);
  assert.equal(savedConfig.settings.selectedGroupName, TARGET_GROUP_NAME);
  assert.equal(savedConfig.settings.isEnabled, false);
  assert.equal(savedConfig.settings.testVerifiedAt, null);

  // Still cannot enable before Test Message passes
  const enableWithoutTest = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ isEnabled: true }),
  });
  assert.equal(enableWithoutTest.status, 400);

  // Creating a ticket before Test + Enable must NOT send or queue any WhatsApp message
  const beforeTicketCreate = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      title: 'Before WA Enabled Ticket',
      description: '<p>Should stay silent on WhatsApp</p>',
      type: 'Task',
      priority: 'MEDIUM',
      assignees: [devUser.id],
    }),
  });
  assert.equal(beforeTicketCreate.status, 201);
  const beforeCreated = (await beforeTicketCreate.json()).ticket;
  createdTicketIds.push(beforeCreated.id);
  assert.equal(sentMessages.length, 0);

  // Explicit Test Message click succeeds and marks testVerifiedAt
  const testMsgRes = await fetch(`${baseUrl}/api/whatsapp/test`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      groupJid: target.jid,
      groupName: target.subject,
    }),
  });
  assert.equal(testMsgRes.status, 200);
  const testMsgData = await testMsgRes.json();
  assert.ok(testMsgData.testVerifiedAt);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].jid, TARGET_GROUP_JID);
  assert.ok(sentMessages[0].text.includes(TARGET_GROUP_NAME));

  // Changing group resets verification + disables auto-notifications
  const changeGroupRes = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      selectedGroupJid: ALT_GROUP_JID,
      selectedGroupName: 'Other Team Group',
    }),
  });
  assert.equal(changeGroupRes.status, 200);
  const changedConfig = await changeGroupRes.json();
  assert.equal(changedConfig.settings.testVerifiedAt, null);
  assert.equal(changedConfig.settings.isEnabled, false);

  // Switch back to Tolii dashboard updates 🖥️, run Test, then enable automatic notifications
  await fetch(`${baseUrl}/api/whatsapp/test`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ groupJid: TARGET_GROUP_JID, groupName: TARGET_GROUP_NAME }),
  });
  const enableRes = await fetch(`${baseUrl}/api/whatsapp/config`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ isEnabled: true }),
  });
  assert.equal(enableRes.status, 200);
  assert.equal((await enableRes.json()).settings.isEnabled, true);
});

test('Full Jira-style ticket & release workflow sends non-duplicated WhatsApp group updates', async () => {
  sentMessages.length = 0;

  // 1. Draft ticket must NOT trigger WhatsApp
  const draftRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      title: 'Draft Venue Booking',
      description: '<p>Draft details</p>',
      type: 'Story',
      priority: 'HIGH',
      assignees: [devUser.id],
      isDraft: true,
    }),
  });
  assert.equal(draftRes.status, 201);
  const draftTicket = (await draftRes.json()).ticket;
  createdTicketIds.push(draftTicket.id);
  await processPendingOutbox();
  assert.equal(sentMessages.length, 0);

  // 2. Publish draft via status route -> triggers DRAFT PUBLISHED
  const publishRes = await fetch(`${baseUrl}/api/tickets/${draftTicket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ status: 'TODO' }),
  });
  assert.equal(publishRes.status, 200);
  await processPendingOutbox();
  assert.equal(sentMessages.length, 1);
  assert.ok(sentMessages[0].text.includes('Draft Published'));
  assert.ok(sentMessages[0].text.includes(draftTicket.ticketId));

  // 3. Create Epic + Child Subtask -> triggers NEW EPIC CREATED & NEW SUBTASK CREATED
  const epicRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      title: 'Venue Booking Epic',
      description: '<p>Top level epic</p>',
      type: 'Epic',
      priority: 'HIGH',
      assignees: [devUser.id],
    }),
  });
  assert.equal(epicRes.status, 201);
  const epic = (await epicRes.json()).ticket;
  createdTicketIds.push(epic.id);

  const subtaskRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      title: 'Implement Venue Booking API',
      description: '<p>Subtask body</p>',
      type: 'Subtask',
      parentId: epic.id,
      priority: 'CRITICAL',
      assignees: [devUser.id],
    }),
  });
  assert.equal(subtaskRes.status, 201);
  const subtask = (await subtaskRes.json()).ticket;
  createdTicketIds.push(subtask.id);

  await processPendingOutbox();
  assert.equal(sentMessages.length, 3);
  assert.ok(sentMessages[1].text.includes('New Epic Created'));
  assert.ok(sentMessages[2].text.includes('New Subtask Created'));
  assert.ok(sentMessages[2].text.includes(epic.ticketId));
  assert.ok(sentMessages[2].text.includes('@919876543210'));
  assert.deepEqual(sentMessages[2].mentions, ['919876543210@s.whatsapp.net']);
  assert.ok(sentMessages[2].text.includes(`https://dashboard.tolii.in/tickets/${subtask.ticketId}`));
  assert.ok(!sentMessages[2].text.includes('http://localhost'));

  // 4. Status transitions: TODO -> IN PROGRESS -> DONE -> VERIFIED -> IN PROGRESS (QA Return)
  const toInProg = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(toInProg.status, 200);

  // Duplicate status call (same status) must NOT produce a second message
  const dupStatus = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(dupStatus.status, 200);

  const toDone = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devToken),
    body: JSON.stringify({ status: 'DONE' }),
  });
  assert.equal(toDone.status, 200);

  const toVerified = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(testerToken),
    body: JSON.stringify({ status: 'VERIFIED' }),
  });
  assert.equal(toVerified.status, 200);

  const qaReturn = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(testerToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(qaReturn.status, 200);

  await processPendingOutbox();
  assert.equal(sentMessages.length, 7);
  assert.ok(sentMessages[3].text.includes('Work Started'));
  assert.ok(sentMessages[4].text.includes('Ready for QA'));
  assert.ok(sentMessages[5].text.includes('QA Verified'));
  assert.ok(sentMessages[6].text.includes('Returned to Development'));

  // 5. Reassign (multi-assignee) + field updates (priority + deadline)
  const updateRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      priority: 'HIGH',
      deadline: '2026-12-25',
      assignees: [devUser.id, testerUser.id],
    }),
  });
  assert.equal(updateRes.status, 200);

  // No-op PATCH with same values must NOT emit any WhatsApp update
  const noopRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}`, {
    method: 'PATCH',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      priority: 'HIGH',
      deadline: '2026-12-25',
      assignees: [devUser.id, testerUser.id],
    }),
  });
  assert.equal(noopRes.status, 200);

  await processPendingOutbox();
  assert.equal(sentMessages.length, 9);
  assert.ok(sentMessages[7].text.includes('Ticket Reassigned'));
  assert.ok(sentMessages[7].text.includes('@919876543210'));
  assert.ok(sentMessages[7].text.includes(`@${testerUser.name}`));
  assert.deepEqual(sentMessages[7].mentions, ['919876543210@s.whatsapp.net']);
  assert.ok(sentMessages[8].text.includes('Ticket Updated'));
  assert.ok(sentMessages[8].text.includes('Priority: CRITICAL -> HIGH'));

  // 6. Comment with @mention
  const firstName = testerUser.name.split(' ')[0];
  const commentRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/comments`, {
    method: 'POST',
    headers: authHeaders(devToken),
    body: JSON.stringify({ text: `Fixed API edge case @${firstName} please retest` }),
  });
  assert.equal(commentRes.status, 201);
  await processPendingOutbox();
  assert.equal(sentMessages.length, 10);
  assert.ok(sentMessages[9].text.includes('New Comment & Mention'));
  assert.ok(sentMessages[9].text.includes(testerUser.name));

  // 7. Standalone attachment upload
  const form = new FormData();
  form.append('attachments', new Blob(['hello log'], { type: 'text/plain' }), 'trace.log');
  const attRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devToken}` },
    body: form,
  });
  assert.equal(attRes.status, 201);
  const attTicket = (await attRes.json()).ticket;
  for (const a of attTicket.attachments || []) {
    if (a?.filename) createdUploadedFiles.push({ filename: a.filename });
  }
  await processPendingOutbox();
  assert.equal(sentMessages.length, 11);
  assert.ok(sentMessages[10].text.includes('Attachments Added'));
  assert.ok(sentMessages[10].text.includes('trace.log'));

  // 8. Link add & remove
  const addLinkRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/links`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({ targetTicketId: draftTicket.ticketId, linkType: 'blocks' }),
  });
  assert.equal(addLinkRes.status, 201);
  const linkedTicketData = (await addLinkRes.json()).ticket;
  const linkId = linkedTicketData.links[0].id;

  const remLinkRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}/links/${linkId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(remLinkRes.status, 200);

  await processPendingOutbox();
  assert.equal(sentMessages.length, 13);
  assert.ok(sentMessages[11].text.includes('Ticket Linked'));
  assert.ok(sentMessages[12].text.includes('Ticket Link Removed'));

  // 9. APK Release Published
  const releaseRes = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      name: 'TOLII QA Build',
      version: '2.9.9',
      buildNumber: 999,
      platform: 'Android',
      framework: 'Flutter',
      releaseNotes: 'Venue booking fixes included.',
      markAsCurrent: false,
      linkedTickets: [subtask.ticketId],
    }),
  });
  assert.equal(releaseRes.status, 201);
  const rel = (await releaseRes.json()).release;
  createdReleaseIds.push(rel.id);
  await processPendingOutbox();
  assert.equal(sentMessages.length, 14);
  assert.ok(sentMessages[13].text.includes('New APK Release'));
  assert.ok(sentMessages[13].text.includes('v2.9.9'));

  // 10. Non-draft ticket deletion
  const delRes = await fetch(`${baseUrl}/api/tickets/${subtask.ticketId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(delRes.status, 200);
  await processPendingOutbox();
  assert.equal(sentMessages.length, 15);
  assert.ok(sentMessages[14].text.includes('Ticket Deleted'));
});

test('Outbox idempotency prevents duplicate sends and socket disconnect does not break APIs', async () => {
  const uniqueKey = `idemp-test-${Date.now()}`;
  const first = await enqueueWhatsappEvent({
    eventKey: uniqueKey,
    eventType: 'TICKET_UPDATED',
    toggleKey: 'notifyUpdated',
    ticketId: null,
    ticketCode: 'TOLII-999',
    actorId: adminUser.id,
    dedupeSummary: 'same-event-summary',
    messageText: 'Unique message payload',
    trigger: false,
  });
  assert.ok(first);
  createdOutboxIds.push(first.id);

  const duplicateSameKey = await enqueueWhatsappEvent({
    eventKey: uniqueKey,
    eventType: 'TICKET_UPDATED',
    toggleKey: 'notifyUpdated',
    ticketId: null,
    ticketCode: 'TOLII-999',
    actorId: adminUser.id,
    dedupeSummary: 'same-event-summary',
    messageText: 'Unique message payload',
    trigger: false,
  });
  assert.equal(duplicateSameKey, null);

  const duplicateBurstHash = await enqueueWhatsappEvent({
    eventKey: `${uniqueKey}-2`,
    eventType: 'TICKET_UPDATED',
    toggleKey: 'notifyUpdated',
    ticketId: null,
    ticketCode: 'TOLII-999',
    actorId: adminUser.id,
    dedupeSummary: 'same-event-summary',
    messageText: 'Unique message payload',
    trigger: false,
  });
  assert.equal(duplicateBurstHash, null);

  // Simulate WhatsApp failure during send; dashboard ticket creation must still succeed
  shouldFailSend = true;
  const countBefore = sentMessages.length;

  await processPendingOutbox();
  const afterFailure = await WhatsappOutbox.findByPk(first.id);
  assert.equal(afterFailure.status, 'pending');
  assert.equal(afterFailure.attempts, 1);
  assert.ok(afterFailure.lastError.includes('Simulated WhatsApp socket disconnect'));

  const ticketDuringOutage = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(adminToken),
    body: JSON.stringify({
      title: 'Created While WA Disconnected',
      description: '<p>Dashboard must not break</p>',
      type: 'Bug',
      priority: 'HIGH',
    }),
  });
  assert.equal(ticketDuringOutage.status, 201);
  createdTicketIds.push((await ticketDuringOutage.json()).ticket.id);

  // Recover connection & clear nextRetryAt for immediate retry check
  shouldFailSend = false;
  await afterFailure.update({ nextRetryAt: null });
  await processPendingOutbox();

  const afterRecovery = await WhatsappOutbox.findByPk(first.id);
  assert.equal(afterRecovery.status, 'sent');
  assert.ok(sentMessages.length > countBefore);

  // Verify LID group mention resolution converts PN JIDs to participant @lid JIDs
  const lidResolved = await whatsappService.resolveGroupMentions(
    TARGET_GROUP_JID,
    'Assignee: @919876543210',
    ['919876543210@s.whatsapp.net'],
    {
      addressingMode: 'lid',
      participants: [
        { id: '250770356211827@lid', phoneNumber: '919876543210@s.whatsapp.net' },
      ],
    }
  );
  assert.equal(lidResolved.text, 'Assignee: @250770356211827');
  assert.deepEqual(lidResolved.mentions, ['250770356211827@lid']);
});
