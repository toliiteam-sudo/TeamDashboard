import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { isProjectScopedPath } from '../src/utils/projectSelection.js';

const apiPath = path.resolve(import.meta.dirname, '..', 'src', 'services', 'api.js');
let src = fs.readFileSync(apiPath, 'utf8');
src = src
  .replace(/import\s*\{\s*isProjectScopedPath\s*\}\s*from\s*['"]\.\.\/utils\/projectSelection\.js['"];?\r?\n?/, '')
  .replace(/import\.meta\.env\.VITE_API_BASE_URL/g, '"https://dashboard-api.tolii.in"')
  .replace(/RETRY_DELAYS_MS = \[1200, 2500\]/, 'RETRY_DELAYS_MS = [10, 20]')
  .replace(/export function /g, 'function ')
  .replace(/export async function /g, 'async function ')
  .replace(/export const /g, 'const ');
src += '\nmodule.exports = { api, fetchAuthorizedBlob, resolveAssetUrl, getTicketAttachmentUrl, setActiveProjectId, getActiveProjectId };';

const storage = new Map();
const mockStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};

const mod = { exports: {} };
let activeFetch = globalThis.fetch;

vm.runInNewContext(src, {
  module: mod,
  exports: mod.exports,
  fetch: (...args) => activeFetch(...args),
  AbortController,
  setTimeout,
  clearTimeout,
  URLSearchParams,
  FormData,
  localStorage: mockStorage,
  URL,
  isProjectScopedPath,
});

const { api, fetchAuthorizedBlob, setActiveProjectId, getActiveProjectId } = mod.exports;

const jsonRes = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const htmlRes = (status, html) =>
  new Response(html, {
    status,
    headers: { 'content-type': 'text/html' },
  });

test('api.login retries transient network errors and recovers', async () => {
  let calls = 0;
  activeFetch = async (url, opts) => {
    calls += 1;
    assert.equal(url, 'https://dashboard-api.tolii.in/api/auth/login');
    assert.equal(opts.method, 'POST');
    if (calls < 3) throw new TypeError('Failed to fetch');
    return jsonRes(200, { token: 'ok-token', user: { id: 1 } });
  };
  const out = await api.login({ email: 'a@b.com', password: 'pw' });
  assert.equal(calls, 3);
  assert.equal(out.token, 'ok-token');
});

test('api.login retries 503 and returns friendly error when exhausted', async () => {
  let calls = 0;
  activeFetch = async () => {
    calls += 1;
    return htmlRes(503, 'Service Unavailable');
  };
  await assert.rejects(
    () => api.login({ email: 'a@b.com', password: 'pw' }),
    (err) => err.status === 503 && err.isTransient === true && /HTTP 503/.test(err.message)
  );
  assert.equal(calls, 3);
});

test('api.login does not retry 401 and preserves server error message', async () => {
  let calls = 0;
  activeFetch = async () => {
    calls += 1;
    return jsonRes(401, { message: 'Invalid email or password.' });
  };
  await assert.rejects(
    () => api.login({ email: 'a@b.com', password: 'bad' }),
    (err) => err.status === 401 && err.message === 'Invalid email or password.'
  );
  assert.equal(calls, 1);
});

test('non-idempotent POST /tickets does not retry on 502', async () => {
  let calls = 0;
  activeFetch = async () => {
    calls += 1;
    return htmlRes(502, 'Bad Gateway');
  };
  await assert.rejects(() => api.createTicket({ title: 'T', description: 'D' }), (err) => err.status === 502);
  assert.equal(calls, 1);
});

test('api.warmUp resolves safely even on network failure', async () => {
  activeFetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  const res = await api.warmUp();
  assert.equal(res, null);
});

test('fetchAuthorizedBlob retries GET on 504 and throws friendly error', async () => {
  let calls = 0;
  activeFetch = async () => {
    calls += 1;
    return htmlRes(504, 'Gateway Timeout');
  };
  await assert.rejects(
    () => fetchAuthorizedBlob('/uploads/test.png'),
    (err) => err.status === 504 && /HTTP 504/.test(err.message)
  );
  assert.equal(calls, 3);
});
