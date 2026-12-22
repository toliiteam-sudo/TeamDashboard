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
  McpCredential,
  McpAuditLog,
  McpIdempotencyKey,
} = require('../src/models/sql');

let server;
let baseUrl;

const createdUserIds = [];
const createdProjectIds = [];
const createdCredentialIds = [];

let globalAdmin;
let projAdmin;
let devUser;
let testerUser;

let globalAdminJwt;
let projAdminJwt;
let devJwt;
let testerJwt;

let testProject;

function signJwt(user) {
  return jwt.sign({ id: user.id }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function createUser(prefix, role) {
  const suffix = crypto.randomBytes(3).toString('hex');
  const u = await User.create({
    name: `${prefix} ${suffix}`,
    email: `mcpui-${prefix.toLowerCase()}-${suffix}@test.local`,
    passwordHash: 'not-used',
    role,
    displayRole: role,
    avatarInitial: prefix.charAt(0).toUpperCase(),
    avatarTone: 'blue',
    isActive: true,
  });
  createdUserIds.push(u.id);
  return u;
}

test.before(async () => {
  await sequelize.authenticate();

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  globalAdmin = await createUser('McpUiAdmin', 'Administrator');
  projAdmin = await createUser('McpUiPAdmin', 'Developer');
  devUser = await createUser('McpUiDev', 'Developer');
  testerUser = await createUser('McpUiTester', 'Tester');

  globalAdminJwt = signJwt(globalAdmin);
  projAdminJwt = signJwt(projAdmin);
  devJwt = signJwt(devUser);
  testerJwt = signJwt(testerUser);

  const key = `MU${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  testProject = await Project.create({
    name: 'MCP UI Connect Project',
    projectKey: key,
    description: 'Admin MCP UI API test project',
    defaultPriority: 'HIGH',
    modulesJson: JSON.stringify(['General']),
    status: 'Active',
    createdById: globalAdmin.id,
  });
  createdProjectIds.push(testProject.id);

  await ProjectMember.bulkCreate([
    { projectId: testProject.id, userId: projAdmin.id, projectRole: 'Project Admin', addedById: globalAdmin.id },
    { projectId: testProject.id, userId: devUser.id, projectRole: 'Developer', addedById: globalAdmin.id },
    { projectId: testProject.id, userId: testerUser.id, projectRole: 'Tester', addedById: globalAdmin.id },
  ]);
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
      await ProjectMember.destroy({ where: { projectId: createdProjectIds } });
      await Project.destroy({ where: { id: createdProjectIds } });
    }
    if (createdUserIds.length > 0) {
      await User.destroy({ where: { id: createdUserIds } });
    }
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
});

test('Admin MCP credential endpoints enforce authentication and Global Administrator RBAC', async () => {
  const unauthGet = await fetch(`${baseUrl}/api/mcp-credentials`);
  assert.equal(unauthGet.status, 401);

  for (const nonAdminJwt of [devJwt, testerJwt, projAdminJwt]) {
    const getRes = await fetch(`${baseUrl}/api/mcp-credentials`, {
      headers: { Authorization: `Bearer ${nonAdminJwt}` },
    });
    assert.equal(getRes.status, 403);

    const postRes = await fetch(`${baseUrl}/api/mcp-credentials`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${nonAdminJwt}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId: devUser.id,
        name: 'Unauthorized Attempt',
        clientType: 'antigravity',
      }),
    });
    assert.equal(postRes.status, 403);
  }
});

test('Global Admin can create, list, verify live /mcp, rotate, and revoke member MCP credentials without exposing tokenHash', async () => {
  // 1. Create credential for devUser restricted to testProject
  const createRes = await fetch(`${baseUrl}/api/mcp-credentials`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${globalAdminJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      userId: devUser.id,
      name: 'Dev Antigravity Kit',
      clientType: 'antigravity',
      scopes: ['read', 'write'],
      projectIdentifiers: [testProject.projectKey],
      expiresDays: 90,
    }),
  });
  assert.equal(createRes.status, 201);
  const createdBody = await createRes.json();
  assert.ok(createdBody.rawToken.startsWith('tolii_mcp_'));
  assert.equal(createdBody.credential.status, 'ACTIVE');
  assert.equal(createdBody.credential.user.id, devUser.id);
  assert.deepEqual(createdBody.credential.scopes, ['read', 'write']);
  assert.equal(createdBody.credential.tokenHash, undefined);
  assert.ok(createdBody.mcpEndpointUrl.endsWith('/mcp'));

  const credId = createdBody.credential.id;
  createdCredentialIds.push(credId);
  const tokenV1 = createdBody.rawToken;

  // 2. List never exposes rawToken or tokenHash
  const listRes = await fetch(`${baseUrl}/api/mcp-credentials`, {
    headers: { Authorization: `Bearer ${globalAdminJwt}` },
  });
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  const listed = listBody.credentials.find((c) => c.id === credId);
  assert.ok(listed);
  assert.equal(listed.rawToken, undefined);
  assert.equal(listed.tokenHash, undefined);
  assert.ok(listed.tokenPrefix.startsWith('tolii_mcp_'));

  // 3. Generated token immediately authenticates against /mcp
  const mcpRes1 = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenV1}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  assert.equal(mcpRes1.status, 200);

  // 4. Rotate invalidates tokenV1 and issues tokenV2
  const rotateRes = await fetch(`${baseUrl}/api/mcp-credentials/${credId}/rotate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${globalAdminJwt}` },
  });
  assert.equal(rotateRes.status, 200);
  const rotateBody = await rotateRes.json();
  const tokenV2 = rotateBody.rawToken;
  assert.ok(tokenV2.startsWith('tolii_mcp_'));
  assert.notEqual(tokenV2, tokenV1);
  assert.equal(rotateBody.credential.tokenHash, undefined);

  const oldMcpRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenV1}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  });
  assert.equal(oldMcpRes.status, 401);

  const newMcpRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenV2}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list' }),
  });
  assert.equal(newMcpRes.status, 200);

  // 5. Revoke invalidates tokenV2 and prevents future rotation/revoke
  const revokeRes = await fetch(`${baseUrl}/api/mcp-credentials/${credId}/revoke`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${globalAdminJwt}` },
  });
  assert.equal(revokeRes.status, 200);
  const revokeBody = await revokeRes.json();
  assert.equal(revokeBody.credential.status, 'REVOKED');

  const revokedMcpRes = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenV2}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list' }),
  });
  assert.equal(revokedMcpRes.status, 401);

  const rotateRevokedRes = await fetch(`${baseUrl}/api/mcp-credentials/${credId}/rotate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${globalAdminJwt}` },
  });
  assert.equal(rotateRevokedRes.status, 409);

  // Non-admin cannot rotate/revoke either
  const nonAdminRevoke = await fetch(`${baseUrl}/api/mcp-credentials/${credId}/revoke`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${devJwt}` },
  });
  assert.equal(nonAdminRevoke.status, 403);
});
