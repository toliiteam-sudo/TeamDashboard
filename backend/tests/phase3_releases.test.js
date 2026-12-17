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
  ReleaseTicket,
  Activity,
  Notification,
} = require('../src/models/sql');

let server;
let baseUrl;

let globalAdmin;
let projAdminA;
let viewerA;
let devB;

let gaToken;
let paAToken;
let viewerAToken;
let devBToken;

let projA;
let projB;
let ticketA1;
let ticketB1;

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
    email: `p33-${prefix.toLowerCase()}-${suffix}@test.local`,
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

  globalAdmin = await createTestUser('GA33', 'Administrator');
  projAdminA = await createTestUser('PAA33', 'Developer');
  viewerA = await createTestUser('ViewA33', 'Developer');
  devB = await createTestUser('DevB33', 'Developer');

  gaToken = signToken(globalAdmin);
  paAToken = signToken(projAdminA);
  viewerAToken = signToken(viewerA);
  devBToken = signToken(devB);

  const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
  projA = await Project.create({
    projectKey: `RA${suf}`,
    name: `Release Alpha ${suf}`,
    status: 'Active',
    defaultPriority: 'HIGH',
    createdById: globalAdmin.id,
  });
  projB = await Project.create({
    projectKey: `RB${suf}`,
    name: `Release Beta ${suf}`,
    status: 'Active',
    defaultPriority: 'MEDIUM',
    createdById: globalAdmin.id,
  });
  createdProjectIds.push(projA.id, projB.id);

  await ProjectMember.bulkCreate([
    { projectId: projA.id, userId: projAdminA.id, projectRole: 'Project Admin' },
    { projectId: projA.id, userId: viewerA.id, projectRole: 'Viewer' },
    { projectId: projB.id, userId: devB.id, projectRole: 'Developer' },
  ]);

  ticketA1 = await Ticket.create({
    projectId: projA.id,
    ticketId: `${projA.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Alpha Release Ticket',
    description: '<p>Alpha</p>',
    reporterId: projAdminA.id,
  });
  ticketB1 = await Ticket.create({
    projectId: projB.id,
    ticketId: `${projB.projectKey}-001`,
    sequenceNumber: 1,
    title: 'Beta Release Ticket',
    description: '<p>Beta</p>',
    reporterId: devB.id,
  });
  createdTicketIds.push(ticketA1.id, ticketB1.id);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (createdProjectIds.length > 0) {
    const { WhatsappOutbox, WhatsappSettings } = require('../src/models/sql');
    await WhatsappOutbox.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await WhatsappSettings.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await Notification.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await Activity.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    const projReleases = await Release.findAll({
      where: { projectId: createdProjectIds },
      attributes: ['id'],
    });
    const relIds = projReleases.map((r) => r.id);
    if (relIds.length > 0) {
      await ReleaseTicket.destroy({ where: { releaseId: relIds } }).catch(() => {});
      await Release.destroy({ where: { id: relIds } }).catch(() => {});
    }
    if (createdTicketIds.length > 0) {
      await Ticket.destroy({ where: { id: createdTicketIds } }).catch(() => {});
    }
    await ProjectMember.destroy({ where: { projectId: createdProjectIds } }).catch(() => {});
    await TicketCounter.destroy({
      where: {
        counterKey: createdProjectIds.flatMap((id) => [
          `project:${id}:tickets`,
          `project:${id}:releases`,
        ]),
      },
    }).catch(() => {});
    await Project.destroy({ where: { id: createdProjectIds } }).catch(() => {});
  }
  if (createdUserIds.length > 0) {
    await Notification.destroy({ where: { userId: createdUserIds } }).catch(() => {});
    await User.destroy({ where: { id: createdUserIds } }).catch(() => {});
  }
});

test('Release model no longer falls back to TOLII when projectId is omitted', async () => {
  let failed = false;
  try {
    await Release.create({
      name: 'No Project Release',
      version: '1.0.0',
      buildNumber: 1,
      releaseDate: new Date(),
      createdById: globalAdmin.id,
    });
  } catch {
    failed = true;
  }
  assert.equal(failed, true);
});

test('Release isolation, independent build numbering, duplicate build rejection, and concurrency', async () => {
  // Missing project context rejected (400)
  const missingList = await fetch(`${baseUrl}/api/releases`, {
    headers: authHeaders(paAToken),
  });
  assert.equal(missingList.status, 400);

  const missingCreate = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(paAToken),
    body: JSON.stringify({ version: '1.0.0', buildNumber: 1 }),
  });
  assert.equal(missingCreate.status, 400);

  // Project A and Project B independently auto-allocate buildNumber = 1
  const [resA1, resB1] = await Promise.all([
    fetch(`${baseUrl}/api/releases`, {
      method: 'POST',
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({
        version: '1.0.0',
        linkedTickets: [ticketA1.ticketId, ticketA1.ticketId],
      }),
    }),
    fetch(`${baseUrl}/api/releases`, {
      method: 'POST',
      headers: authHeaders(devBToken, { 'X-Project-Id': String(projB.id) }),
      body: JSON.stringify({
        version: '1.0.0',
        linkedTickets: [ticketB1.ticketId],
      }),
    }),
  ]);
  assert.equal(resA1.status, 201);
  assert.equal(resB1.status, 201);

  const relA1 = (await resA1.json()).release;
  const relB1 = (await resB1.json()).release;

  assert.equal(relA1.projectId, projA.id);
  assert.equal(relA1.buildNumber, 1);
  assert.equal(relA1.name, `${projA.projectKey} v1.0.0`);
  assert.deepEqual(relA1.linkedTickets, [ticketA1.ticketId]);

  assert.equal(relB1.projectId, projB.id);
  assert.equal(relB1.buildNumber, 1);
  assert.equal(relB1.name, `${projB.projectKey} v1.0.0`);

  // Duplicate buildNumber in same project -> 409
  const dupBuild = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({ version: '1.0.1', buildNumber: 1 }),
  });
  assert.equal(dupBuild.status, 409);

  // Project A user cannot list or view Project B releases (403); conflicting header rejected (403)
  const listBAsA = await fetch(`${baseUrl}/api/releases`, {
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projB.id) }),
  });
  assert.equal(listBAsA.status, 403);

  const detailBAsA = await fetch(`${baseUrl}/api/releases/${relB1.id}`, {
    headers: authHeaders(paAToken),
  });
  assert.equal(detailBAsA.status, 403);

  const conflictDetail = await fetch(`${baseUrl}/api/releases/${relB1.id}`, {
    headers: authHeaders(gaToken, { 'X-Project-Id': String(projA.id) }),
  });
  assert.equal(conflictDetail.status, 403);

  // Global Admin accesses both projects
  const gaListB = await fetch(`${baseUrl}/api/releases`, {
    headers: authHeaders(gaToken, { 'X-Project-Id': String(projB.id) }),
  });
  assert.equal(gaListB.status, 200);
  assert.equal((await gaListB.json()).releases.length, 1);

  // Concurrent release creation with auto-allocated build numbers + markAsCurrent
  const concRes = await Promise.all(
    [2, 3, 4].map((n) =>
      fetch(`${baseUrl}/api/releases`, {
        method: 'POST',
        headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
        body: JSON.stringify({ version: `1.0.${n}`, markAsCurrent: true }),
      })
    )
  );
  const concBuilds = [];
  for (const r of concRes) {
    assert.equal(r.status, 201);
    concBuilds.push((await r.json()).release.buildNumber);
  }
  assert.equal(new Set(concBuilds).size, 3);

  // Only ONE current release exists in Project A, and Project B's current release is untouched
  const currentA = await Release.findAll({
    where: { projectId: projA.id, isCurrent: true },
  });
  assert.equal(currentA.length, 1);

  const freshB1 = await Release.findByPk(relB1.id);
  assert.equal(freshB1.isCurrent, true);
  assert.equal(freshB1.status, 'Current');
});

test('ReleaseTicket cross-project isolation, counter rollback on failure, and project notifications', async () => {
  const beforeCounter = await TicketCounter.findByPk(`project:${projA.id}:releases`);
  const beforeSeq = beforeCounter ? Number(beforeCounter.lastSequence) : 0;

  // Linking Project B ticket to Project A release fails (400) and rolls back counter
  const crossLinkRes = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      version: '9.9.9',
      linkedTickets: [ticketB1.ticketId],
    }),
  });
  assert.equal(crossLinkRes.status, 400);

  const afterCounter = await TicketCounter.findByPk(`project:${projA.id}:releases`);
  assert.equal(afterCounter ? Number(afterCounter.lastSequence) : 0, beforeSeq);

  // Notification for Project A release was NOT delivered to Project B-only user (devB)
  const devBNotif = await Notification.findOne({
    where: { userId: devB.id, projectId: projA.id, category: 'APK release' },
  });
  assert.equal(devBNotif, null);

  const viewerANotif = await Notification.findOne({
    where: { userId: viewerA.id, projectId: projA.id, category: 'APK release' },
  });
  assert.ok(viewerANotif);
});

test('Release RBAC (Viewer 403, Project Admin cross-project 403) and Archived project lifecycle (409)', async () => {
  const createRes = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({
      version: '2.0.0',
      linkedTickets: [ticketA1.ticketId],
    }),
  });
  assert.equal(createRes.status, 201);
  const relA = (await createRes.json()).release;

  // Viewer can read release detail (200), cannot create or archive (403)
  const viewerRead = await fetch(`${baseUrl}/api/releases/${relA.id}`, {
    headers: authHeaders(viewerAToken),
  });
  assert.equal(viewerRead.status, 200);
  const viewerDetail = await viewerRead.json();
  assert.equal(viewerDetail.linkedTickets.length, 1);
  assert.equal(viewerDetail.linkedTickets[0].ticketId, ticketA1.ticketId);

  const viewerCreate = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(viewerAToken, { 'X-Project-Id': String(projA.id) }),
    body: JSON.stringify({ version: '2.0.1' }),
  });
  assert.equal(viewerCreate.status, 403);

  const viewerArchive = await fetch(`${baseUrl}/api/releases/${relA.id}/archive`, {
    method: 'PATCH',
    headers: authHeaders(viewerAToken),
  });
  assert.equal(viewerArchive.status, 403);

  // Project B user cannot archive Project A release (403)
  const crossArchive = await fetch(`${baseUrl}/api/releases/${relA.id}/archive`, {
    method: 'PATCH',
    headers: authHeaders(devBToken),
  });
  assert.equal(crossArchive.status, 403);

  // Archived project: releases remain readable (200), create & archive return 409
  await projA.update({ status: 'Archived', archivedAt: new Date() });
  try {
    const readArchived = await fetch(`${baseUrl}/api/releases/${relA.id}`, {
      headers: authHeaders(paAToken),
    });
    assert.equal(readArchived.status, 200);

    const createArchived = await fetch(`${baseUrl}/api/releases`, {
      method: 'POST',
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({ version: '2.0.2' }),
    });
    assert.equal(createArchived.status, 409);

    const archiveArchived = await fetch(`${baseUrl}/api/releases/${relA.id}/archive`, {
      method: 'PATCH',
      headers: authHeaders(paAToken),
    });
    assert.equal(archiveArchived.status, 409);
  } finally {
    await projA.update({ status: 'Active', archivedAt: null });
  }

  // Active project archive succeeds (200) without affecting Project B releases
  const okArchive = await fetch(`${baseUrl}/api/releases/${relA.id}/archive`, {
    method: 'PATCH',
    headers: authHeaders(paAToken),
  });
  assert.equal(okArchive.status, 200);
  assert.equal((await okArchive.json()).release.status, 'Archived');

  const projBCurrentCount = await Release.count({
    where: { projectId: projB.id, isCurrent: true },
  });
  assert.equal(projBCurrentCount, 1);
});

test('Project Admin cannot create release in another project and explicit buildNumber rolls back on failure', async () => {
  const crossCreate = await fetch(`${baseUrl}/api/releases`, {
    method: 'POST',
    headers: authHeaders(paAToken, { 'X-Project-Id': String(projB.id) }),
    body: JSON.stringify({ version: '3.0.0', buildNumber: 55 }),
  });
  assert.equal(crossCreate.status, 403);

  const beforeCounter = await TicketCounter.findByPk(`project:${projA.id}:releases`);
  const beforeSeq = beforeCounter ? Number(beforeCounter.lastSequence) : 0;

  const origReleaseCreate = Release.create.bind(Release);
  Release.create = async () => {
    throw new Error('Simulated Release.create failure');
  };
  try {
    const res = await fetch(`${baseUrl}/api/releases`, {
      method: 'POST',
      headers: authHeaders(paAToken, { 'X-Project-Id': String(projA.id) }),
      body: JSON.stringify({ version: '3.0.1', buildNumber: beforeSeq + 100 }),
    });
    assert.equal(res.status, 500);
  } finally {
    Release.create = origReleaseCreate;
  }

  const afterCounter = await TicketCounter.findByPk(`project:${projA.id}:releases`);
  assert.equal(afterCounter ? Number(afterCounter.lastSequence) : 0, beforeSeq);
});
