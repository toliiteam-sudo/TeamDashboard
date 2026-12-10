const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

require('../src/config/loadEnv');

process.env.NODE_ENV = 'production';
process.env.CLIENT_URL = process.env.CLIENT_URL || 'https://dashboard.tolii.in';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-ephemeral-jwt-secret-key-0123456789';

const app = require('../src/app');
const { sequelize } = require('../src/models/sql');

let server;
let baseUrl;

test.before(async () => {
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await sequelize.close().catch(() => {});
});

test('GET /api/health returns 200 and mysql status', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'mysql');
});

test('CORS preflight allows configured CLIENT_URL and rejects unknown origins', async () => {
  const allowedOrigin = process.env.CLIENT_URL.split(',')[0].trim();

  const okPreflight = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: allowedOrigin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization,content-type',
    },
  });
  assert.equal(okPreflight.status, 204);
  assert.equal(okPreflight.headers.get('access-control-allow-origin'), allowedOrigin);

  const blockedPreflight = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://unauthorized.example.com',
      'Access-Control-Request-Method': 'POST',
    },
  });
  assert.equal(blockedPreflight.status, 403);
  assert.equal(blockedPreflight.headers.get('access-control-allow-origin'), null);
});

test('POST /api/auth/login validates required fields and rejects invalid credentials', async () => {
  const emptyRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(emptyRes.status, 400);

  const badRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'nonexistent@example.invalid', password: 'wrong-password' }),
  });
  assert.equal(badRes.status, 401);
});

test('Protected endpoints and media routes enforce authentication', async () => {
  for (const route of ['/api/auth/me', '/api/tickets', '/api/dashboard', '/api/users', '/api/releases', '/api/settings', '/uploads/missing.png']) {
    const res = await fetch(`${baseUrl}${route}`);
    assert.equal(res.status, 401, `Expected 401 for unauthenticated ${route}`);
  }

  const invalidJwt = await fetch(`${baseUrl}/api/auth/me`, {
    headers: { Authorization: 'Bearer invalid.jwt.token' },
  });
  assert.equal(invalidJwt.status, 401);
});

test('SPA fallback serves built frontend routes when frontend/dist exists', async (t) => {
  const distIndex = path.resolve(__dirname, '..', '..', 'frontend', 'dist', 'index.html');
  if (!fs.existsSync(distIndex)) {
    t.skip('frontend/dist not built yet');
    return;
  }
  const res = await fetch(`${baseUrl}/login`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<div id="root">'));
});
