import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  DEFAULT_PROJECT_MODULES,
  getProjectStorageKey,
  selectInitialProject,
  isProjectScopedPath,
  getProjectCapabilities,
} from '../src/utils/projectSelection.js';

const apiPath = path.resolve(import.meta.dirname, '..', 'src', 'services', 'api.js');
let apiSrc = fs.readFileSync(apiPath, 'utf8');
apiSrc = apiSrc
  .replace(/import\s*\{\s*isProjectScopedPath\s*\}\s*from\s*['"]\.\.\/utils\/projectSelection\.js['"];?\r?\n?/, '')
  .replace(/import\.meta\.env\.VITE_API_BASE_URL/g, '"http://localhost:5000"')
  .replace(/RETRY_DELAYS_MS = \[1200, 2500\]/, 'RETRY_DELAYS_MS = [10, 20]')
  .replace(/export function /g, 'function ')
  .replace(/export async function /g, 'async function ')
  .replace(/export const /g, 'const ');
apiSrc += '\nmodule.exports = { api, fetchAuthorizedBlob, setActiveProjectId, getActiveProjectId };';

const storage = new Map();
const mockStorage = {
  getItem: (k) => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};

const mod = { exports: {} };
let activeFetch = globalThis.fetch;

vm.runInNewContext(apiSrc, {
  module: mod,
  exports: mod.exports,
  fetch: (...args) => activeFetch(...args),
  AbortController,
  setTimeout,
  clearTimeout,
  URLSearchParams,
  FormData,
  localStorage: mockStorage,
  URL: {
    createObjectURL: () => 'blob:mock-url',
    revokeObjectURL: () => {},
  },
  isProjectScopedPath,
});

const { api, fetchAuthorizedBlob, setActiveProjectId, getActiveProjectId } = mod.exports;

const jsonRes = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const TOLII = {
  id: 1,
  projectKey: 'TOLII',
  name: 'TOLII Workspace',
  status: 'Active',
  myProjectRole: 'Project Admin',
};
const CRM = {
  id: 2,
  projectKey: 'CRM',
  name: 'CRM Portal',
  status: 'Active',
  myProjectRole: 'Developer',
};
const ARCHIVED_PROJ = {
  id: 3,
  projectKey: 'OLD',
  name: 'Legacy Archive',
  status: 'Archived',
  myProjectRole: 'Project Admin',
};

test('selectInitialProject defaults to TOLII when accessible and no saved ID exists', () => {
  const chosen = selectInitialProject([CRM, TOLII, ARCHIVED_PROJ], null);
  assert.equal(chosen?.id, 1);
  assert.equal(chosen?.projectKey, 'TOLII');
});

test('selectInitialProject auto-selects when user has only one accessible project', () => {
  const chosen = selectInitialProject([CRM], null);
  assert.equal(chosen?.id, 2);
});

test('selectInitialProject restores persisted project ID across refreshes when still accessible', () => {
  const storageKey = getProjectStorageKey({ id: 42 });
  mockStorage.setItem(storageKey, '2');
  const saved = mockStorage.getItem(storageKey);
  const chosen = selectInitialProject([TOLII, CRM], saved);
  assert.equal(chosen?.id, 2);
});

test('selectInitialProject ignores invalid or inaccessible saved project ID and falls back to active project', () => {
  const chosen = selectInitialProject([CRM, TOLII], '999');
  assert.equal(chosen?.id, 1);
});

test('selectInitialProject falls back to archived project only when no active projects exist', () => {
  const chosen = selectInitialProject([ARCHIVED_PROJ], null);
  assert.equal(chosen?.id, 3);
  assert.equal(selectInitialProject([], '1'), null);
});

test('isProjectScopedPath attaches X-Project-Id for project-scoped endpoints and excludes global/public routes', () => {
  assert.equal(isProjectScopedPath('/dashboard'), true);
  assert.equal(isProjectScopedPath('/tickets?limit=10'), true);
  assert.equal(isProjectScopedPath('/releases/12'), true);
  assert.equal(isProjectScopedPath('/users/notifications'), true);
  assert.equal(isProjectScopedPath('/users?projectId=2'), true);
  assert.equal(isProjectScopedPath('/whatsapp/status'), true);
  assert.equal(isProjectScopedPath('/whatsapp/config'), true);
  assert.equal(isProjectScopedPath('/whatsapp/test'), true);

  assert.equal(isProjectScopedPath('/auth/login'), false);
  assert.equal(isProjectScopedPath('/projects'), false);
  assert.equal(isProjectScopedPath('/projects/2/members'), false);
  assert.equal(isProjectScopedPath('/health'), false);
  assert.equal(isProjectScopedPath('/settings'), false);
  assert.equal(isProjectScopedPath('/users'), false);
  assert.equal(isProjectScopedPath('/users/me'), false);
  assert.equal(isProjectScopedPath('/users/5/permissions'), false);
  assert.equal(isProjectScopedPath('/users/invite'), false);
  assert.equal(isProjectScopedPath('/whatsapp/connect'), false);
  assert.equal(isProjectScopedPath('/whatsapp/disconnect'), false);
});

test('API client injects X-Project-Id on project-scoped requests and omits it on global routes', async () => {
  mockStorage.setItem('tolii_token', 'jwt-test');
  setActiveProjectId(2);
  assert.equal(getActiveProjectId(), '2');

  const seen = [];
  activeFetch = async (url, init) => {
    seen.push({ url, headers: init.headers });
    return jsonRes(200, { ok: true });
  };

  await api.getDashboard();
  await api.getTickets({ limit: 5 });
  await api.getProjects();
  await api.getUsers();
  await api.getUsers({ projectId: 2 });
  await api.getSettings();
  await api.getWhatsappStatus();
  await api.connectWhatsapp();

  assert.equal(seen[0].headers['X-Project-Id'], '2');
  assert.equal(seen[1].headers['X-Project-Id'], '2');
  assert.equal(seen[2].headers['X-Project-Id'], undefined);
  assert.equal(seen[3].headers['X-Project-Id'], undefined);
  assert.equal(seen[4].headers['X-Project-Id'], '2');
  assert.equal(seen[5].headers['X-Project-Id'], undefined);
  assert.equal(seen[6].headers['X-Project-Id'], '2');
  assert.equal(seen[7].headers['X-Project-Id'], undefined);

  setActiveProjectId(null);
});

test('API client respects AbortController signal during rapid project switching', async () => {
  setActiveProjectId(1);
  const controller = new AbortController();
  activeFetch = async (_url, init) => {
    if (init.signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    }
    return jsonRes(200, { ok: true });
  };
  controller.abort();
  await assert.rejects(() => api.getDashboard({ signal: controller.signal }), {
    name: 'AbortError',
  });
  setActiveProjectId(null);
});

test('getProjectCapabilities enforces Global Admin, Project Admin, Developer, Tester, Viewer, Hybrid Admin+Tester, and Archived rules', () => {
  const globalAdmin = { role: 'Administrator', additionalRole: null };
  const hybridAdminTester = { role: 'Administrator', additionalRole: 'Tester' };
  const normalUser = { role: 'Developer', additionalRole: null };
  const globalTester = { role: 'Tester', additionalRole: null };

  // Global Administrator
  const gaCaps = getProjectCapabilities(globalAdmin, { status: 'Active', myProjectRole: null });
  assert.equal(gaCaps.isGlobalAdmin, true);
  assert.equal(gaCaps.canWriteWork, true);
  assert.equal(gaCaps.canDeleteTicket, true);
  assert.equal(gaCaps.canManageMembers, true);
  assert.equal(gaCaps.canManageProject, true);
  assert.equal(gaCaps.canManageWhatsapp, true);
  assert.equal(gaCaps.canVerifyQa, false);

  // Hybrid Global Admin + Tester (Kuldip/Hetal/Vatsal)
  const hybridCaps = getProjectCapabilities(hybridAdminTester, { status: 'Active', myProjectRole: null });
  assert.equal(hybridCaps.isGlobalAdmin, true);
  assert.equal(hybridCaps.canVerifyQa, true);
  assert.equal(hybridCaps.canWriteWork, true);

  // Project Admin
  const paCaps = getProjectCapabilities(normalUser, { status: 'Active', myProjectRole: 'Project Admin' });
  assert.equal(paCaps.isProjectAdmin, true);
  assert.equal(paCaps.canWriteWork, true);
  assert.equal(paCaps.canVerifyQa, false);
  assert.equal(paCaps.canDeleteTicket, true);
  assert.equal(paCaps.canManageMembers, true);
  assert.equal(paCaps.canManageProject, false);
  assert.equal(paCaps.canManageWhatsapp, true);

  // Developer
  const devCaps = getProjectCapabilities(normalUser, { status: 'Active', myProjectRole: 'Developer' });
  assert.equal(devCaps.isDeveloper, true);
  assert.equal(devCaps.canWriteWork, true);
  assert.equal(devCaps.canVerifyQa, false);
  assert.equal(devCaps.canDeleteTicket, false);
  assert.equal(devCaps.canManageMembers, false);
  assert.equal(devCaps.canManageWhatsapp, false);

  // Tester
  const testerCaps = getProjectCapabilities(globalTester, { status: 'Active', myProjectRole: 'Tester' });
  assert.equal(testerCaps.isTester, true);
  assert.equal(testerCaps.canWriteWork, true);
  assert.equal(testerCaps.canVerifyQa, true);
  assert.equal(testerCaps.canManageMembers, false);

  // Viewer (read-only)
  const viewerCaps = getProjectCapabilities(globalTester, { status: 'Active', myProjectRole: 'Viewer' });
  assert.equal(viewerCaps.isViewer, true);
  assert.equal(viewerCaps.canRead, true);
  assert.equal(viewerCaps.canWriteWork, false);
  assert.equal(viewerCaps.canVerifyQa, false);
  assert.equal(viewerCaps.canDeleteTicket, false);
  assert.equal(viewerCaps.canManageMembers, false);
  assert.equal(viewerCaps.canManageWhatsapp, false);

  // Archived project blocks all project work/member/WhatsApp writes even for Global Admin + Tester
  const archCaps = getProjectCapabilities(hybridAdminTester, ARCHIVED_PROJ);
  assert.equal(archCaps.isArchived, true);
  assert.equal(archCaps.canRead, true);
  assert.equal(archCaps.canWriteWork, false);
  assert.equal(archCaps.canVerifyQa, false);
  assert.equal(archCaps.canDeleteTicket, false);
  assert.equal(archCaps.canManageMembers, false);
  assert.equal(archCaps.canManageWhatsapp, false);
  assert.equal(archCaps.canManageProject, true);

  // No project selected
  const emptyCaps = getProjectCapabilities(normalUser, null);
  assert.equal(emptyCaps.canRead, false);
  assert.equal(emptyCaps.canWriteWork, false);
  assert.ok(Array.isArray(DEFAULT_PROJECT_MODULES) && DEFAULT_PROJECT_MODULES.length > 0);
});

test('fetchAuthorizedBlob attaches X-Project-Id for ticket attachment API URLs and omits it on external URLs', async () => {
  mockStorage.setItem('tolii_token', 'jwt-test');
  setActiveProjectId(3);

  const seen = [];
  activeFetch = async (url, init) => {
    seen.push({ url, headers: init.headers });
    return new Response(new Blob(['ok'], { type: 'text/plain' }), {
      status: 200,
      headers: { 'content-type': 'text/plain' },
    });
  };

  await fetchAuthorizedBlob('http://localhost:5000/api/tickets/CRM-001/attachments/14');
  await fetchAuthorizedBlob('https://cdn.example.com/public/file.png');

  assert.equal(seen[0].headers['X-Project-Id'], '3');
  assert.equal(seen[1].headers['X-Project-Id'], undefined);
  setActiveProjectId(null);
});

test('KanbanBoardPage does not reference undefined hasRole and all hasRole usages are imported', () => {
  const kanbanPath = path.resolve(import.meta.dirname, '..', 'src', 'pages', 'KanbanBoardPage.jsx');
  const kanbanSrc = fs.readFileSync(kanbanPath, 'utf8');
  assert.equal(/\bhasRole\s*\(/.test(kanbanSrc), false);
  assert.ok(kanbanSrc.includes('capabilities.canVerifyQa'));
  assert.ok(kanbanSrc.includes('capabilities.canWriteWork'));
});
