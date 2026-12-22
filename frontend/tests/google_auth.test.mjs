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
src += '\n;globalThis.__testExports = { api };';

function createApi(fetchImpl) {
  const ctx = {
    URL,
    AbortController,
    Headers,
    Response,
    setTimeout,
    clearTimeout,
    fetch: fetchImpl,
    isProjectScopedPath,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    window: { dispatchEvent: () => {} },
    CustomEvent: class CustomEvent {},
    Blob: globalThis.Blob,
    FormData: globalThis.FormData,
  };
  vm.runInNewContext(src, ctx);
  return ctx.__testExports.api;
}

test('api.getGoogleAuthConfig and api.loginWithGoogle call the expected auth endpoints', async () => {
  const calls = [];
  const api = createApi(async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
    if (String(url).endsWith('/auth/google-config')) {
      return new Response(JSON.stringify({ enabled: true, clientId: 'test-client-id' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        token: 'jwt-token',
        user: { id: 1, name: 'Hetal', avatarUrl: 'https://lh3.googleusercontent.com/a/photo' },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  });

  const cfg = await api.getGoogleAuthConfig();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.clientId, 'test-client-id');

  const loginRes = await api.loginWithGoogle('google-id-token');
  assert.equal(loginRes.user.avatarUrl, 'https://lh3.googleusercontent.com/a/photo');
  assert.equal(calls[1].method, 'POST');
  assert.equal(JSON.parse(calls[1].body).credential, 'google-id-token');
});
