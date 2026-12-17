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
  TicketAttachment,
  TicketComment,
  TicketLink,
  Activity,
  Notification,
} = require('../src/models/sql');
const { deleteStoredFiles } = require('../src/services/objectStorage');

let server;
let baseUrl;

let globalAdmin;
let hybridAdminTester;
let projAdminA;
let devA;
let testerA;
let viewerA;
let devB;

let gaToken;
let hybridToken;
let paAToken;
let devAToken;
let testerAToken;
let viewerAToken;
let devBToken;

let projA;
let projB;

const createdUserIds = [];
const createdProjectIds = [];
const createdTicketIds = [];
const createdUploadedFiles = [];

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
    name: `${prefix}${suffix}`,
    email: `p32-${prefix.toLowerCase()}-${suffix}@test.local`,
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

  globalAdmin = await createTestUser('GA32', 'Administrator');
  hybridAdminTester = await createTestUser('Hyb32', 'Administrator', 'Tester');
  projAdminA = await createTestUser('PAA32', 'Developer');
  devA = await createTestUser('DevA32', 'Developer');
  testerA = await createTestUser('TestA32', 'Tester');
  viewerA = await createTestUser('ViewA32', 'Developer');
  devB = await createTestUser('DevB32', 'Developer');

  gaToken = signToken(globalAdmin);
  hybridToken = signToken(hybridAdminTester);
  paAToken = signToken(projAdminA);
  devAToken = signToken(devA);
  testerAToken = signToken(testerA);
  viewerAToken = signToken(viewerA);
  devBToken = signToken(devB);

  const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
  projA = await Project.create({
    projectKey: `CR${suf}`,
    name: `CRM ${suf}`,
    status: 'Active',
    defaultPriority: 'HIGH',
    createdById: globalAdmin.id,
  });
  projB = await Project.create({
    projectKey: `QA${suf}`,
    name: `QA ${suf}`,
    status: 'Active',
    defaultPriority: 'MEDIUM',
    createdById: globalAdmin.id,
  });
  createdProjectIds.push(projA.id, projB.id);

  await ProjectMember.bulkCreate([
    { projectId: projA.id, userId: projAdminA.id, projectRole: 'Project Admin' },
    { projectId: projA.id, userId: devA.id, projectRole: 'Developer' },
    { projectId: projA.id, userId: testerA.id, projectRole: 'Tester' },
    { projectId: projA.id, userId: viewerA.id, projectRole: 'Viewer' },
    { projectId: projB.id, userId: devB.id, projectRole: 'Developer' },
  ]);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (createdUploadedFiles.length > 0) {
    await deleteStoredFiles(createdUploadedFiles).catch(() => {});
  }
  if (createdProjectIds.length > 0) {
    const { WhatsappOutbox, WhatsappSettings } = require('../src/models/sql');
    await WhatsappOutbox.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await WhatsappSettings.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await Notification.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await Activity.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    const projTickets = await Ticket.findAll({
      where: { projectId: createdProjectIds },
      attributes: ['id'],
    });
    const tIds = projTickets.map((t) => t.id);
    if (tIds.length > 0) {
      await TicketLink.destroy({ where: { sourceTicketId: tIds } }).catch(() => {});
      await TicketLink.destroy({ where: { targetTicketId: tIds } }).catch(() => {});
      await TicketAttachment.destroy({ where: { ticketId: tIds } }).catch(() => {});
      await TicketComment.destroy({ where: { ticketId: tIds } }).catch(() => {});
      await Ticket.destroy({ where: { id: tIds } }).catch(() => {});
    }
    await ProjectMember.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await TicketCounter.destroy({
      where: { counterKey: createdProjectIds.map((id) => `project:${id}:tickets`) },
    }).catch(() => {});
    await Project.destroy({ where: { id: createdProjectIds } }).catch(() => {});
  }
  if (createdUserIds.length > 0) {
    await Notification.destroy({ where: { userId: createdUserIds } }).catch(() => {});
    await User.destroy({ where: { id: createdUserIds } }).catch(() => {});
  }
});

test('Ticket model no longer falls back to TOLII when projectId is omitted', async () => {
  let failed = false;
  try {
    await Ticket.create({
      ticketId: 'NOFALLBACK-001',
      sequenceNumber: 1,
      title: 'Missing project',
      description: '<p>Should fail</p>',
      reporterId: globalAdmin.id,
    });
  } catch {
    failed = true;
  }
  assert.equal(failed, true);
});

test('Project isolation, independent ticket numbering, concurrency, and counter rollback', async () => {
  // Missing project context rejected (400)
  const missingGet = await fetch(`${baseUrl}/api/tickets`, {
    headers: authHeaders(devAToken),
  });
  assert.equal(missingGet.status, 400);

  const missingPost = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ title: 'No project', description: '<p>Body</p>' }),
  });
  assert.equal(missingPost.status, 400);

  // Project A and Project B independently generate sequenceNumber = 1
  const [resA1, resB1] = await Promise.all([
    fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({
        title: 'CRM First Ticket',
        description: '<p>CRM details</p>',
        assignees: [devA.id],
      }),
    }),
    fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
      body: JSON.stringify({
        title: 'QA First Ticket',
        description: '<p>QA details</p>',
        assignees: [devB.id],
      }),
    }),
  ]);
  assert.equal(resA1.status, 201);
  assert.equal(resB1.status, 201);
  const ticketA1 = (await resA1.json()).ticket;
  const ticketB1 = (await resB1.json()).ticket;
  createdTicketIds.push(ticketA1.id, ticketB1.id);

  assert.equal(ticketA1.ticketId, `${projA.projectKey}-001`);
  assert.equal(ticketA1.sequenceNumber, 1);
  assert.equal(ticketA1.projectId, projA.id);

  assert.equal(ticketB1.ticketId, `${projB.projectKey}-001`);
  assert.equal(ticketB1.sequenceNumber, 1);
  assert.equal(ticketB1.projectId, projB.id);

  // Project A user cannot list Project B tickets or read Project B ticket detail (403)
  const listBAsA = await fetch(`${baseUrl}/api/tickets`, {
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projB.id) }),
  });
  assert.equal(listBAsA.status, 403);

  const getBAsA = await fetch(`${baseUrl}/api/tickets/${ticketB1.ticketId}`, {
    headers: authHeaders(devAToken),
  });
  assert.equal(getBAsA.status, 403);

  // Conflicting X-Project-Id header cannot authorize another project's ticket (403)
  const conflictGet = await fetch(`${baseUrl}/api/tickets/${ticketB1.ticketId}`, {
    headers: authHeaders(gaToken, { 'X-Project-Id': String(projA.id) }),
  });
  assert.equal(conflictGet.status, 403);

  // Global Admin accesses both projects' tickets
  const gaGetB = await fetch(`${baseUrl}/api/tickets/${ticketB1.ticketId}`, {
    headers: authHeaders(gaToken),
  });
  assert.equal(gaGetB.status, 200);

  // Failed ticket creation (cross-project assignee -> 400) rolls back counter
  const counterBeforeFail = await TicketCounter.findByPk(`project:${projA.id}:tickets`);
  const badAssigneeRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Cross Project Assignee',
      description: '<p>Should fail</p>',
      assignees: [devB.id],
    }),
  });
  assert.equal(badAssigneeRes.status, 400);
  const counterAfterFail = await TicketCounter.findByPk(`project:${projA.id}:tickets`);
  assert.equal(counterAfterFail.lastSequence, counterBeforeFail.lastSequence);

  // Concurrent ticket creation produces unique sequential IDs
  const concResults = await Promise.all(
    [1, 2, 3, 4].map((n) =>
      fetch(`${baseUrl}/api/tickets`, {
        method: 'POST',
        headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
        body: JSON.stringify({
          title: `Concurrent Ticket ${n}`,
          description: `<p>Concurrent ${n}</p>`,
        }),
      })
    )
  );
  const concTickets = [];
  for (const r of concResults) {
    assert.equal(r.status, 201);
    const t = (await r.json()).ticket;
    concTickets.push(t);
    createdTicketIds.push(t.id);
  }
  const uniqueIds = new Set(concTickets.map((t) => t.ticketId));
  assert.equal(uniqueIds.size, 4);
});

test('Hierarchy and ticket links enforce same-project boundaries', async () => {
  const epicARes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Project A Epic',
      description: '<p>Epic A</p>',
      type: 'Epic',
    }),
  });
  assert.equal(epicARes.status, 201);
  const epicA = (await epicARes.json()).ticket;
  createdTicketIds.push(epicA.id);

  const ticketBRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({
      title: 'Project B Story',
      description: '<p>Story B</p>',
      type: 'Story',
    }),
  });
  const ticketB = (await ticketBRes.json()).ticket;
  createdTicketIds.push(ticketB.id);

  // Cross-project parent assignment on create -> 400
  const crossParentCreate = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({
      title: 'Cross Parent Story',
      description: '<p>Should fail</p>',
      type: 'Story',
      parentId: epicA.ticketId,
    }),
  });
  assert.equal(crossParentCreate.status, 400);

  // Cross-project parent assignment on update -> 400
  const crossParentUpdate = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}`, {
    method: 'PATCH',
    headers: authHeaders(devBToken),
    body: JSON.stringify({ parentId: epicA.ticketId }),
  });
  assert.equal(crossParentUpdate.status, 400);

  // Valid same-project Story under Epic A -> 201
  const storyARes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Project A Story',
      description: '<p>Story A</p>',
      type: 'Story',
      parentId: epicA.ticketId,
    }),
  });
  assert.equal(storyARes.status, 201);
  const storyA = (await storyARes.json()).ticket;
  createdTicketIds.push(storyA.id);
  assert.equal(storyA.parentId, epicA.id);

  // Cross-project link -> 400
  const crossLink = await fetch(`${baseUrl}/api/tickets/${storyA.ticketId}/links`, {
    method: 'POST',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ targetTicketId: ticketB.ticketId, linkType: 'relates_to' }),
  });
  assert.equal(crossLink.status, 400);

  // Valid same-project link -> 201
  const sameLink = await fetch(`${baseUrl}/api/tickets/${storyA.ticketId}/links`, {
    method: 'POST',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ targetTicketId: epicA.ticketId, linkType: 'relates_to' }),
  });
  assert.equal(sameLink.status, 201);
});

test('Role enforcement: Viewer read-only, Developer vs Tester QA, Project Admin, Hybrid Admin+Tester', async () => {
  const createRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'RBAC Workflow Ticket',
      description: '<p>Workflow test</p>',
      assignees: [devA.id],
    }),
  });
  assert.equal(createRes.status, 201);
  const ticket = (await createRes.json()).ticket;
  createdTicketIds.push(ticket.id);

  // Viewer cannot create, edit, status-change, comment, link, or delete (403)
  const viewerCreate = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(viewerAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({ title: 'Viewer Fail', description: '<p>Fail</p>' }),
  });
  assert.equal(viewerCreate.status, 403);

  const viewerEdit = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}`, {
    method: 'PATCH',
    headers: authHeaders(viewerAToken),
    body: JSON.stringify({ title: 'Hacked' }),
  });
  assert.equal(viewerEdit.status, 403);

  const viewerComment = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/comments`, {
    method: 'POST',
    headers: authHeaders(viewerAToken),
    body: JSON.stringify({ text: 'Viewer comment' }),
  });
  assert.equal(viewerComment.status, 403);

  const viewerDelete = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}`, {
    method: 'DELETE',
    headers: authHeaders(viewerAToken),
  });
  assert.equal(viewerDelete.status, 403);

  // Developer moves TODO -> IN PROGRESS -> DONE
  const toProg = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(toProg.status, 200);

  const toDone = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ status: 'DONE' }),
  });
  assert.equal(toDone.status, 200);

  // Developer CANNOT verify (403)
  const devVerify = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ status: 'VERIFIED' }),
  });
  assert.equal(devVerify.status, 403);

  // Project Tester CAN verify (200) and return to IN PROGRESS (200)
  const testerVerify = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(testerAToken),
    body: JSON.stringify({ status: 'VERIFIED' }),
  });
  assert.equal(testerVerify.status, 200);

  const testerReturn = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(testerAToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(testerReturn.status, 200);

  // Global Admin + Tester (Kuldip/Hetal/Vatsal pattern) retains QA VERIFIED rights
  await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ status: 'DONE' }),
  });
  const hybridVerify = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(hybridToken),
    body: JSON.stringify({ status: 'VERIFIED' }),
  });
  assert.equal(hybridVerify.status, 200);

  // Project Admin of A cannot delete Project B ticket (403), CAN delete Project A ticket (200)
  const bCreate = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({ title: 'B Delete Target', description: '<p>B</p>' }),
  });
  const bTicket = (await bCreate.json()).ticket;
  createdTicketIds.push(bTicket.id);

  const paACrossDel = await fetch(`${baseUrl}/api/tickets/${bTicket.ticketId}`, {
    method: 'DELETE',
    headers: authHeaders(paAToken),
  });
  assert.equal(paACrossDel.status, 403);

  const paADel = await fetch(`${baseUrl}/api/tickets/${ticket.ticketId}`, {
    method: 'DELETE',
    headers: authHeaders(paAToken),
  });
  assert.equal(paADel.status, 200);
});

test('Comments @mentions isolation and attachment security (/uploads/:filename & /attachments/:id)', async () => {
  const createRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Attachment Security Ticket',
      description: '<p>Testing uploads</p>',
    }),
  });
  assert.equal(createRes.status, 201);
  const ticketA = (await createRes.json()).ticket;
  createdTicketIds.push(ticketA.id);

  // Cross-project @mention of devB in Project A comment does NOT notify devB
  const commentRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/comments`, {
    method: 'POST',
    headers: authHeaders(devAToken),
    body: JSON.stringify({ text: `Hello @${devB.name} and @${testerA.name}` }),
  });
  assert.equal(commentRes.status, 201);

  const devBMention = await Notification.findOne({
    where: { userId: devB.id, ticketCode: ticketA.ticketId },
  });
  assert.equal(devBMention, null);

  const testerAMention = await Notification.findOne({
    where: { userId: testerA.id, ticketCode: ticketA.ticketId, category: 'Mention' },
  });
  assert.ok(testerAMention);

  // Upload attachment to Project A ticket
  const form = new FormData();
  form.append('attachments', new Blob(['secret-project-a-data'], { type: 'text/plain' }), 'secret-a.txt');
  const attRes = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devAToken}` },
    body: form,
  });
  assert.equal(attRes.status, 201);
  const attTicket = (await attRes.json()).ticket;
  const att = attTicket.attachments[0];
  assert.ok(att);
  createdUploadedFiles.push({ filename: att.filename });

  // Authorized Project A member (including Viewer) can download via both routes
  const dlTicketRoute = await fetch(
    `${baseUrl}/api/tickets/${ticketA.ticketId}/attachments/${att.id}`,
    { headers: { Authorization: `Bearer ${viewerAToken}` } }
  );
  assert.equal(dlTicketRoute.status, 200);
  assert.equal(await dlTicketRoute.text(), 'secret-project-a-data');

  const dlUploadsRoute = await fetch(`${baseUrl}/uploads/${att.filename}`, {
    headers: { Authorization: `Bearer ${viewerAToken}` },
  });
  assert.equal(dlUploadsRoute.status, 200);
  assert.equal(await dlUploadsRoute.text(), 'secret-project-a-data');

  // Project B user CANNOT download via /api/tickets/:id/attachments/:attId OR by guessing /uploads/:filename (403)
  const crossAttRoute = await fetch(
    `${baseUrl}/api/tickets/${ticketA.ticketId}/attachments/${att.id}`,
    { headers: { Authorization: `Bearer ${devBToken}` } }
  );
  assert.equal(crossAttRoute.status, 403);

  const crossUploadsRoute = await fetch(`${baseUrl}/uploads/${att.filename}`, {
    headers: { Authorization: `Bearer ${devBToken}` },
  });
  assert.equal(crossUploadsRoute.status, 403);

  // Unassociated / nonexistent filename returns 404
  const orphanRes = await fetch(`${baseUrl}/uploads/nonexistent-file-123.txt`, {
    headers: { Authorization: `Bearer ${gaToken}` },
  });
  assert.equal(orphanRes.status, 404);
});

test('Archived project tickets remain readable and reject all mutations with 409', async () => {
  const createRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({
      title: 'Archived Target Ticket',
      description: '<p>Before archive</p>',
      assignees: [devB.id],
    }),
  });
  const ticketB = (await createRes.json()).ticket;
  createdTicketIds.push(ticketB.id);

  await projB.update({ status: 'Archived', archivedAt: new Date() });
  try {
    // Readable (200)
    const readRes = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}`, {
      headers: authHeaders(devBToken),
    });
    assert.equal(readRes.status, 200);

    // Create, update, status, comment, attachment, link all -> 409
    const createArch = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
      body: JSON.stringify({ title: 'Fail', description: '<p>Fail</p>' }),
    });
    assert.equal(createArch.status, 409);

    const patchArch = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}`, {
      method: 'PATCH',
      headers: authHeaders(devBToken),
      body: JSON.stringify({ title: 'Fail Edit' }),
    });
    assert.equal(patchArch.status, 409);

    const statusArch = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}/status`, {
      method: 'PATCH',
      headers: authHeaders(devBToken),
      body: JSON.stringify({ status: 'IN PROGRESS' }),
    });
    assert.equal(statusArch.status, 409);

    const commentArch = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}/comments`, {
      method: 'POST',
      headers: authHeaders(devBToken),
      body: JSON.stringify({ text: 'Fail comment' }),
    });
    assert.equal(commentArch.status, 409);

    const form = new FormData();
    form.append('attachments', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
    const attArch = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devBToken}` },
      body: form,
    });
    assert.equal(attArch.status, 409);

    const linkArch = await fetch(`${baseUrl}/api/tickets/${ticketB.ticketId}/links`, {
      method: 'POST',
      headers: authHeaders(devBToken),
      body: JSON.stringify({ targetTicketId: ticketB.ticketId, linkType: 'relates_to' }),
    });
    assert.equal(linkArch.status, 409);
  } finally {
    await projB.update({ status: 'Active', archivedAt: null });
  }
});

test('Unauthorized or Viewer upload attempts do not write files to disk before rejection', async () => {
  const fs = require('node:fs');
  const { uploadsDir } = require('../src/services/objectStorage');

  const createRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Pre-Upload Auth Guard Ticket',
      description: '<p>Guard check</p>',
    }),
  });
  assert.equal(createRes.status, 201);
  const ticketA = (await createRes.json()).ticket;
  createdTicketIds.push(ticketA.id);

  const listFiles = () => (fs.existsSync(uploadsDir) ? fs.readdirSync(uploadsDir).sort() : []);
  const beforeFiles = listFiles();

  // Cross-project upload (devB on Project A ticket) -> 403, no file written
  const form1 = new FormData();
  form1.append('attachments', new Blob(['blocked-b'], { type: 'text/plain' }), 'blocked-b.txt');
  const crossUpload = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devBToken}` },
    body: form1,
  });
  assert.equal(crossUpload.status, 403);
  assert.deepEqual(listFiles(), beforeFiles);

  // Viewer comment with attachment -> 403, no file written
  const form2 = new FormData();
  form2.append('text', 'Viewer comment');
  form2.append('attachments', new Blob(['blocked-v'], { type: 'text/plain' }), 'blocked-v.txt');
  const viewerCommentUpload = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${viewerAToken}` },
    body: form2,
  });
  assert.equal(viewerCommentUpload.status, 403);
  assert.deepEqual(listFiles(), beforeFiles);

  // Archived project upload -> 409, no file written
  await projA.update({ status: 'Archived', archivedAt: new Date() });
  try {
    const form3 = new FormData();
    form3.append('attachments', new Blob(['blocked-arch'], { type: 'text/plain' }), 'blocked-arch.txt');
    const archUpload = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/attachments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${devAToken}` },
      body: form3,
    });
    assert.equal(archUpload.status, 409);
    assert.deepEqual(listFiles(), beforeFiles);
  } finally {
    await projA.update({ status: 'Active', archivedAt: null });
  }
});

test('Viewer blocked on all remaining ticket mutations, path traversal rejected, and archived delete returns 409', async () => {
  const createRes = await fetch(`${baseUrl}/api/tickets`, {
    method: 'POST',
    headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      title: 'Viewer Matrix Target',
      description: '<p>Matrix</p>',
      assignees: [devA.id],
    }),
  });
  const ticketA = (await createRes.json()).ticket;
  createdTicketIds.push(ticketA.id);

  // Viewer blocked on status, attachments, links
  const viewerStatus = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/status`, {
    method: 'PATCH',
    headers: authHeaders(viewerAToken),
    body: JSON.stringify({ status: 'IN PROGRESS' }),
  });
  assert.equal(viewerStatus.status, 403);

  const form = new FormData();
  form.append('attachments', new Blob(['v'], { type: 'text/plain' }), 'v.txt');
  const viewerAtt = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/attachments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${viewerAToken}` },
    body: form,
  });
  assert.equal(viewerAtt.status, 403);

  const viewerLink = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/links`, {
    method: 'POST',
    headers: authHeaders(viewerAToken),
    body: JSON.stringify({ targetTicketId: ticketA.ticketId, linkType: 'relates_to' }),
  });
  assert.equal(viewerLink.status, 403);

  const viewerUnlink = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}/links/1`, {
    method: 'DELETE',
    headers: authHeaders(viewerAToken),
  });
  assert.equal(viewerUnlink.status, 403);

  // Encoded path traversal attempt -> 404
  const traversalRes = await fetch(`${baseUrl}/uploads/..%2F..%2Fpackage.json`, {
    headers: { Authorization: `Bearer ${gaToken}` },
  });
  assert.equal(traversalRes.status, 404);

  // Archived project DELETE ticket -> 409
  await projA.update({ status: 'Archived', archivedAt: new Date() });
  try {
    const delArch = await fetch(`${baseUrl}/api/tickets/${ticketA.ticketId}`, {
      method: 'DELETE',
      headers: authHeaders(paAToken),
    });
    assert.equal(delArch.status, 409);
  } finally {
    await projA.update({ status: 'Active', archivedAt: null });
  }
});

test('Ticket creation rolls back TicketCounter when Ticket.create fails mid-transaction', async () => {
  const beforeCounter = await TicketCounter.findByPk(`project:${projA.id}:tickets`);
  const beforeSeq = beforeCounter ? Number(beforeCounter.lastSequence) : 0;

  const origTicketCreate = Ticket.create.bind(Ticket);
  Ticket.create = async () => {
    throw new Error('Simulated Ticket.create failure');
  };
  try {
    const res = await fetch(`${baseUrl}/api/tickets`, {
      method: 'POST',
      headers: authHeaders(devAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({
        title: 'Should Rollback Counter',
        description: '<p>Rollback</p>',
      }),
    });
    assert.equal(res.status, 500);
  } finally {
    Ticket.create = origTicketCreate;
  }

  const afterCounter = await TicketCounter.findByPk(`project:${projA.id}:tickets`);
  assert.equal(afterCounter ? Number(afterCounter.lastSequence) : 0, beforeSeq);
});
