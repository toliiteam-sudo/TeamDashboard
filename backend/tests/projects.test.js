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
  TicketCounter,
} = require('../src/models/sql');
const { getEffectiveProjectCapabilities } = require('../src/utils/rolePermissions');
const { requireProjectAccess } = require('../src/middleware/projectContext');

let server;
let baseUrl;
let globalAdmin;
let hybridAdminTester;
let projAdminUser;
let devUser;
let testerUser;
let viewerUser;
let outsiderUser;

let globalAdminToken;
let hybridToken;
let projAdminToken;
let devToken;
let testerToken;
let viewerToken;
let outsiderToken;

const createdUserIds = [];
const createdProjectIds = [];

function signToken(user) {
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

function authHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function createTestUser(namePrefix, role, additionalRole = null) {
  const suffix = crypto.randomBytes(4).toString('hex');
  const user = await User.create({
    name: `${namePrefix} ${suffix}`,
    email: `proj-${namePrefix.toLowerCase()}-${suffix}@test.local`,
    passwordHash: 'not-used-in-jwt-test',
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

test.before(async () => {
  await sequelize.authenticate();

  globalAdmin = await createTestUser('GlobalAdmin', 'Administrator');
  hybridAdminTester = await createTestUser('HybridKuldip', 'Administrator', 'Tester');
  projAdminUser = await createTestUser('ProjAdmin', 'Developer');
  devUser = await createTestUser('Dev', 'Developer');
  testerUser = await createTestUser('Tester', 'Tester');
  viewerUser = await createTestUser('Viewer', 'Developer');
  outsiderUser = await createTestUser('Outsider', 'Developer');

  globalAdminToken = signToken(globalAdmin);
  hybridToken = signToken(hybridAdminTester);
  projAdminToken = signToken(projAdminUser);
  devToken = signToken(devUser);
  testerToken = signToken(testerUser);
  viewerToken = signToken(viewerUser);
  outsiderToken = signToken(outsiderUser);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  if (createdProjectIds.length > 0) {
    await ProjectMember.destroy({ where: { projectId: createdProjectIds } });
    const counterKeys = createdProjectIds.map((id) => `project:${id}:tickets`);
    await TicketCounter.destroy({ where: { counterKey: counterKeys } });
    await Project.destroy({ where: { id: createdProjectIds } });
  }
  if (createdUserIds.length > 0) {
    await User.destroy({ where: { id: createdUserIds } });
  }
});

test('Project routes enforce authentication (401)', async () => {
  const resList = await fetch(`${baseUrl}/api/projects`);
  assert.equal(resList.status, 401);

  const resCreate = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Unauth', projectKey: 'UNAUTH' }),
  });
  assert.equal(resCreate.status, 401);

  const resMembers = await fetch(`${baseUrl}/api/projects/1/members`);
  assert.equal(resMembers.status, 401);
});

test('Global Admin creates projects with key normalization, validation, and duplicate rejection', async () => {
  const key = `P2${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  // Non-admin cannot create project
  const forbidden = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(devToken),
    body: JSON.stringify({ name: 'Blocked', projectKey: key }),
  });
  assert.equal(forbidden.status, 403);

  // Invalid keys rejected (422)
  for (const badKey of ['A', 'bad-key!', 'TOO_LONG_PROJECT_KEY_123', '']) {
    const badRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ name: 'Bad Key Project', projectKey: badKey }),
    });
    assert.equal(badRes.status, 422, `Expected 422 for key '${badKey}'`);
  }

  // Valid create with whitespace & lowercase key normalized
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({
      name: 'Mobile Payments',
      projectKey: `  ${key.toLowerCase()}  `,
      description: 'Payments team project',
      defaultPriority: 'HIGH',
      modules: ['Checkout', 'Refunds'],
    }),
  });
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json();
  assert.equal(createdBody.project.projectKey, key);
  assert.equal(createdBody.project.defaultPriority, 'HIGH');
  assert.deepEqual(createdBody.project.modules, ['Checkout', 'Refunds']);
  createdProjectIds.push(createdBody.project.id);

  // Counter initialized
  const counter = await TicketCounter.findByPk(`project:${createdBody.project.id}:tickets`);
  assert.ok(counter);
  assert.equal(counter.lastSequence, 0);

  // Duplicate key rejected (409)
  const dupRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Duplicate', projectKey: key }),
  });
  assert.equal(dupRes.status, 409);

  // Key change rejected (422)
  const keyEditRes = await fetch(`${baseUrl}/api/projects/${createdBody.project.id}`, {
    method: 'PATCH',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ projectKey: 'OTHERKEY' }),
  });
  assert.equal(keyEditRes.status, 422);
});

test('Global Admin sees all projects without membership; Hybrid Admin+Tester retains QA rights', async () => {
  const key = `GA${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const res = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Admin Visibility Test', projectKey: key }),
  });
  assert.equal(res.status, 201);
  const { project } = await res.json();
  createdProjectIds.push(project.id);

  // hybridAdminTester has NO ProjectMember row on this project, yet sees & accesses it
  const listRes = await fetch(`${baseUrl}/api/projects`, {
    headers: authHeaders(hybridToken),
  });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  const found = listBody.projects.find((p) => p.id === project.id);
  assert.ok(found, 'Global Admin+Tester should see project without membership row');
  assert.equal(found.capabilities.canManageProject, true);
  assert.equal(found.capabilities.canVerifyQa, true);
});

test('Membership management, project role enforcement, and last Project Admin protection', async () => {
  const keyA = `PA${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const keyB = `PB${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  const [resA, resB] = await Promise.all([
    fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ name: 'Project A', projectKey: keyA }),
    }),
    fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ name: 'Project B', projectKey: keyB }),
    }),
  ]);
  const projA = (await resA.json()).project;
  const projB = (await resB.json()).project;
  createdProjectIds.push(projA.id, projB.id);

  // Add projAdminUser as Project Admin on Project A
  const addPaRes = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: projAdminUser.id, projectRole: 'Project Admin' }),
  });
  assert.equal(addPaRes.status, 201);

  // Remove globalAdmin from Project A so projAdminUser is the ONLY Project Admin on Project A
  const rmGaRes = await fetch(
    `${baseUrl}/api/projects/${projA.id}/members/${globalAdmin.id}`,
    {
      method: 'DELETE',
      headers: authHeaders(globalAdminToken),
    }
  );
  assert.equal(rmGaRes.status, 200);

  // Project Admin can add Developer, Tester, Viewer to Project A
  for (const [u, role] of [
    [devUser, 'Developer'],
    [testerUser, 'Tester'],
    [viewerUser, 'Viewer'],
  ]) {
    const r = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
      method: 'POST',
      headers: authHeaders(projAdminToken),
      body: JSON.stringify({ userId: u.id, projectRole: role }),
    });
    assert.equal(r.status, 201);
  }

  // Global User.role of projAdminUser must remain 'Developer'
  const refreshedPaUser = await User.findByPk(projAdminUser.id);
  assert.equal(refreshedPaUser.role, 'Developer');

  // Project Admin CANNOT create/update/archive projects (global admin only)
  const paEditRes = await fetch(`${baseUrl}/api/projects/${projA.id}`, {
    method: 'PATCH',
    headers: authHeaders(projAdminToken),
    body: JSON.stringify({ name: 'Hacked' }),
  });
  assert.equal(paEditRes.status, 403);

  // Project Admin of A CANNOT access or manipulate Project B memberships (403)
  const crossRes = await fetch(`${baseUrl}/api/projects/${projB.id}/members`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });
  assert.equal(crossRes.status, 403);

  // Developer, Tester, Viewer CANNOT manage memberships (403)
  for (const tok of [devToken, testerToken, viewerToken]) {
    const r = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
      method: 'POST',
      headers: authHeaders(tok),
      body: JSON.stringify({ userId: outsiderUser.id, projectRole: 'Viewer' }),
    });
    assert.equal(r.status, 403);
  }

  // Outsider CANNOT read Project A or its members (403); nonexistent project -> 404
  const outRes = await fetch(`${baseUrl}/api/projects/${projA.id}`, {
    headers: authHeaders(outsiderToken),
  });
  assert.equal(outRes.status, 403);

  const notFoundRes = await fetch(`${baseUrl}/api/projects/99999999`, {
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(notFoundRes.status, 404);

  // Duplicate membership -> 409; nonexistent user -> 404; invalid role -> 422
  const dupMemRes = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });
  assert.equal(dupMemRes.status, 409);

  const missingUserRes = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
    body: JSON.stringify({ userId: 99999999, projectRole: 'Viewer' }),
  });
  assert.equal(missingUserRes.status, 404);

  const badRoleRes = await fetch(`${baseUrl}/api/projects/${projA.id}/members`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
    body: JSON.stringify({ userId: outsiderUser.id, projectRole: 'SuperAdmin' }),
  });
  assert.equal(badRoleRes.status, 422);

  // Last Project Admin protection: demote or remove without replacement -> 409
  const demoteLastRes = await fetch(
    `${baseUrl}/api/projects/${projA.id}/members/${projAdminUser.id}`,
    {
      method: 'PATCH',
      headers: authHeaders(projAdminToken),
      body: JSON.stringify({ projectRole: 'Developer' }),
    }
  );
  assert.equal(demoteLastRes.status, 409);

  const removeLastRes = await fetch(
    `${baseUrl}/api/projects/${projA.id}/members/${projAdminUser.id}`,
    {
      method: 'DELETE',
      headers: authHeaders(projAdminToken),
    }
  );
  assert.equal(removeLastRes.status, 409);

  // Demote last Project Admin WITH replacementAdminUserId -> 200
  const handoffRes = await fetch(
    `${baseUrl}/api/projects/${projA.id}/members/${projAdminUser.id}`,
    {
      method: 'PATCH',
      headers: authHeaders(projAdminToken),
      body: JSON.stringify({
        projectRole: 'Developer',
        replacementAdminUserId: devUser.id,
      }),
    }
  );
  assert.equal(handoffRes.status, 200);

  // Verify capability matrix for Developer, Tester, Viewer
  const devCaps = getEffectiveProjectCapabilities(
    { role: 'Developer', additionalRole: null },
    { projectRole: 'Developer' }
  );
  assert.equal(devCaps.canWriteWork, true);
  assert.equal(devCaps.canVerifyQa, false);

  const testerCaps = getEffectiveProjectCapabilities(
    { role: 'Tester', additionalRole: null },
    { projectRole: 'Tester' }
  );
  assert.equal(testerCaps.canWriteWork, true);
  assert.equal(testerCaps.canVerifyQa, true);

  const viewerCaps = getEffectiveProjectCapabilities(
    { role: 'Developer', additionalRole: null },
    { projectRole: 'Viewer' }
  );
  assert.equal(viewerCaps.canRead, true);
  assert.equal(viewerCaps.canWriteWork, false);
  assert.equal(viewerCaps.canManageMembers, false);
});

test('Project archive & restore lifecycle and context middleware enforcement', async () => {
  const key = `AR${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const res = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Archive Lifecycle', projectKey: key }),
  });
  const proj = (await res.json()).project;
  createdProjectIds.push(proj.id);

  await fetch(`${baseUrl}/api/projects/${proj.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: projAdminUser.id, projectRole: 'Project Admin' }),
  });

  // Project Admin cannot archive (403)
  const paArchive = await fetch(`${baseUrl}/api/projects/${proj.id}/archive`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
  });
  assert.equal(paArchive.status, 403);

  // Global Admin archives (200)
  const gaArchive = await fetch(`${baseUrl}/api/projects/${proj.id}/archive`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(gaArchive.status, 200);
  const archivedProj = (await gaArchive.json()).project;
  assert.equal(archivedProj.status, 'Archived');
  assert.ok(archivedProj.archivedAt);

  // Archived project remains readable (200)
  const readArchived = await fetch(`${baseUrl}/api/projects/${proj.id}`, {
    headers: authHeaders(projAdminToken),
  });
  assert.equal(readArchived.status, 200);

  // Archived project rejects metadata updates & membership changes (409)
  const editArchived = await fetch(`${baseUrl}/api/projects/${proj.id}`, {
    method: 'PATCH',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Should Fail' }),
  });
  assert.equal(editArchived.status, 409);

  const addMemberArchived = await fetch(`${baseUrl}/api/projects/${proj.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });
  assert.equal(addMemberArchived.status, 409);

  // Middleware requireProjectAccess({ source: 'context', requireActive: true }) rejects missing (400) & archived (409)
  const mw = requireProjectAccess({ source: 'context', requireActive: true });
  let statusSeen = null;
  const mockRes = {
    status(code) {
      statusSeen = code;
      return { json: () => {} };
    },
  };
  await mw({ user: { id: globalAdmin.id, role: 'Administrator', roles: ['Administrator'] }, headers: {}, query: {}, body: {}, params: {} }, mockRes, () => {});
  assert.equal(statusSeen, 400);

  statusSeen = null;
  await mw(
    {
      user: { id: globalAdmin.id, role: 'Administrator', roles: ['Administrator'] },
      headers: { 'x-project-id': String(proj.id) },
      query: {},
      body: {},
      params: {},
    },
    mockRes,
    () => {}
  );
  assert.equal(statusSeen, 409);

  // Restore project (200)
  const restoreRes = await fetch(`${baseUrl}/api/projects/${proj.id}/restore`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(restoreRes.status, 200);
  const restored = (await restoreRes.json()).project;
  assert.equal(restored.status, 'Active');
  assert.equal(restored.archivedAt, null);
});

test('Concurrent Project Admin demote/remove leaves at least one Project Admin', async () => {
  const key = `CC${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Concurrency Test', projectKey: key }),
  });
  assert.equal(createRes.status, 201);
  const { project } = await createRes.json();
  createdProjectIds.push(project.id);

  // Add projAdminUser as a second Project Admin (total 2 admins: globalAdmin + projAdminUser)
  const addRes = await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: projAdminUser.id, projectRole: 'Project Admin' }),
  });
  assert.equal(addRes.status, 201);

  // Fire simultaneous demote (globalAdmin) and remove (projAdminUser)
  const [r1, r2] = await Promise.all([
    fetch(`${baseUrl}/api/projects/${project.id}/members/${globalAdmin.id}`, {
      method: 'PATCH',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ projectRole: 'Developer' }),
    }),
    fetch(`${baseUrl}/api/projects/${project.id}/members/${projAdminUser.id}`, {
      method: 'DELETE',
      headers: authHeaders(projAdminToken),
    }),
  ]);

  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const remainingAdmins = await ProjectMember.findAll({
    where: { projectId: project.id, projectRole: 'Project Admin' },
  });
  assert.equal(remainingAdmins.length, 1);
});

test('Project creation rolls back cleanly on TicketCounter or ProjectMember failure', async () => {
  const key1 = `RB${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const origCounterCreate = TicketCounter.create.bind(TicketCounter);
  TicketCounter.create = async () => {
    throw new Error('Simulated TicketCounter failure');
  };
  try {
    const res1 = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ name: 'Rollback Counter', projectKey: key1 }),
    });
    assert.equal(res1.status, 500);
  } finally {
    TicketCounter.create = origCounterCreate;
  }
  assert.equal(await Project.findOne({ where: { projectKey: key1 } }), null);

  const key2 = `RM${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const origMemberCreate = ProjectMember.create.bind(ProjectMember);
  ProjectMember.create = async () => {
    throw new Error('Simulated ProjectMember failure');
  };
  try {
    const res2 = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ name: 'Rollback Member', projectKey: key2 }),
    });
    assert.equal(res2.status, 500);
  } finally {
    ProjectMember.create = origMemberCreate;
  }
  const orphanProj = await Project.findOne({ where: { projectKey: key2 } });
  assert.equal(orphanProj, null);
});

test('DELETE last Project Admin with replacementAdminUserId promotes and removes atomically', async () => {
  const key = `RP${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Atomic Replacement', projectKey: key }),
  });
  const { project } = await createRes.json();
  createdProjectIds.push(project.id);

  await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });

  const delRes = await fetch(
    `${baseUrl}/api/projects/${project.id}/members/${globalAdmin.id}`,
    {
      method: 'DELETE',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ replacementAdminUserId: devUser.id }),
    }
  );
  assert.equal(delRes.status, 200);

  const oldMembership = await ProjectMember.findOne({
    where: { projectId: project.id, userId: globalAdmin.id },
  });
  assert.equal(oldMembership, null);

  const promoted = await ProjectMember.findOne({
    where: { projectId: project.id, userId: devUser.id },
  });
  assert.equal(promoted.projectRole, 'Project Admin');
});

test('Archived project blocks PATCH/DELETE members and repeated archive/restore returns 409', async () => {
  const key = `AR2${crypto.randomBytes(2).toString('hex').toUpperCase()}`.slice(0, 16);
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Archive Edge Cases', projectKey: key }),
  });
  const { project } = await createRes.json();
  createdProjectIds.push(project.id);

  await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });

  // Repeated restore while Active -> 409
  const doubleRestore = await fetch(`${baseUrl}/api/projects/${project.id}/restore`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(doubleRestore.status, 409);

  // Archive -> 200; repeated archive -> 409
  const arch1 = await fetch(`${baseUrl}/api/projects/${project.id}/archive`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(arch1.status, 200);

  const arch2 = await fetch(`${baseUrl}/api/projects/${project.id}/archive`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  assert.equal(arch2.status, 409);

  // PATCH & DELETE members on archived project -> 409
  const patchArchived = await fetch(
    `${baseUrl}/api/projects/${project.id}/members/${devUser.id}`,
    {
      method: 'PATCH',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ projectRole: 'Tester' }),
    }
  );
  assert.equal(patchArchived.status, 409);

  const delArchived = await fetch(
    `${baseUrl}/api/projects/${project.id}/members/${devUser.id}`,
    {
      method: 'DELETE',
      headers: authHeaders(globalAdminToken),
    }
  );
  assert.equal(delArchived.status, 409);
});

test('Authorization edge cases: outsider GET members, non-admin restore, unauthorized member mutations', async () => {
  const key = `AE${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Auth Edge Cases', projectKey: key }),
  });
  const { project } = await createRes.json();
  createdProjectIds.push(project.id);

  await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: projAdminUser.id, projectRole: 'Project Admin' }),
  });
  await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
  });

  // Outsider GET members -> 403
  const outsiderGetMembers = await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    headers: authHeaders(outsiderToken),
  });
  assert.equal(outsiderGetMembers.status, 403);

  // Archive, then Project Admin attempts restore -> 403
  await fetch(`${baseUrl}/api/projects/${project.id}/archive`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });
  const paRestore = await fetch(`${baseUrl}/api/projects/${project.id}/restore`, {
    method: 'POST',
    headers: authHeaders(projAdminToken),
  });
  assert.equal(paRestore.status, 403);

  await fetch(`${baseUrl}/api/projects/${project.id}/restore`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
  });

  // Developer attempts PATCH & DELETE membership -> 403 and membership unchanged
  const devPatch = await fetch(
    `${baseUrl}/api/projects/${project.id}/members/${projAdminUser.id}`,
    {
      method: 'PATCH',
      headers: authHeaders(devToken),
      body: JSON.stringify({ projectRole: 'Viewer' }),
    }
  );
  assert.equal(devPatch.status, 403);

  const devDelete = await fetch(
    `${baseUrl}/api/projects/${project.id}/members/${projAdminUser.id}`,
    {
      method: 'DELETE',
      headers: authHeaders(devToken),
    }
  );
  assert.equal(devDelete.status, 403);

  const stillAdmin = await ProjectMember.findOne({
    where: { projectId: project.id, userId: projAdminUser.id },
  });
  assert.equal(stillAdmin.projectRole, 'Project Admin');
});

test('Archive vs membership concurrency: row locking prevents post-archive membership writes', async () => {
  const key = `AC${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const createRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ name: 'Archive Concurrency', projectKey: key }),
  });
  const { project } = await createRes.json();
  createdProjectIds.push(project.id);

  // Fire archive and add-member simultaneously
  const [archiveRes, addMemberRes] = await Promise.all([
    fetch(`${baseUrl}/api/projects/${project.id}/archive`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
    }),
    fetch(`${baseUrl}/api/projects/${project.id}/members`, {
      method: 'POST',
      headers: authHeaders(globalAdminToken),
      body: JSON.stringify({ userId: devUser.id, projectRole: 'Developer' }),
    }),
  ]);

  assert.equal(archiveRes.status, 200);
  // Either addMember ran before archive (201) or was serialized after archive and rejected (409)
  assert.ok([201, 409].includes(addMemberRes.status));

  const finalProject = await Project.findByPk(project.id);
  assert.equal(finalProject.status, 'Archived');

  // Any subsequent membership write after archive completes must be rejected (409)
  const postArchiveRes = await fetch(`${baseUrl}/api/projects/${project.id}/members`, {
    method: 'POST',
    headers: authHeaders(globalAdminToken),
    body: JSON.stringify({ userId: testerUser.id, projectRole: 'Tester' }),
  });
  assert.equal(postArchiveRes.status, 409);
});
