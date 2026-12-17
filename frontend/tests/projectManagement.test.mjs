import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { isProjectScopedPath } from '../src/utils/projectSelection.js';
import {
  normalizeProjectKey,
  parseModulesInput,
  validateProjectForm,
  filterProjectsList,
  getAvailableUsersForProject,
  isLastProjectAdmin,
  isGlobalAdministrator,
  canManageProjectMembers,
  canSeeProjectsNav,
} from '../src/utils/projectManagement.js';

const apiPath = path.resolve(import.meta.dirname, '..', 'src', 'services', 'api.js');
let apiSrc = fs.readFileSync(apiPath, 'utf8');
apiSrc = apiSrc
  .replace(/import\s*\{\s*isProjectScopedPath\s*\}\s*from\s*['"]\.\.\/utils\/projectSelection\.js['"];?\r?\n?/, '')
  .replace(/import\.meta\.env\.VITE_API_BASE_URL/g, '"http://localhost:5000"')
  .replace(/RETRY_DELAYS_MS = \[1200, 2500\]/, 'RETRY_DELAYS_MS = [10, 20]')
  .replace(/export function /g, 'function ')
  .replace(/export async function /g, 'async function ')
  .replace(/export const /g, 'const ');
apiSrc += '\nmodule.exports = { api };';

const storage = new Map([['tolii_token', 'jwt-admin']]);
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
  URL,
  isProjectScopedPath,
});

const { api } = mod.exports;

const jsonRes = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('normalizeProjectKey trims whitespace and uppercases input', () => {
  assert.equal(normalizeProjectKey('  crm01 '), 'CRM01');
  assert.equal(normalizeProjectKey('tolii'), 'TOLII');
});

test('parseModulesInput splits, trims, and deduplicates modules', () => {
  assert.deepEqual(parseModulesInput(' Auth, Booking, auth , , Payments '), [
    'Auth',
    'Booking',
    'auth',
    'Payments',
  ]);
  assert.deepEqual(parseModulesInput('Core\nBilling\nCore'), ['Core', 'Billing']);
});

test('validateProjectForm enforces required fields on create and omits projectKey on edit', () => {
  const invalid = validateProjectForm({
    name: '',
    projectKey: 'x',
    modules: '',
    isEdit: false,
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.name);
  assert.ok(invalid.errors.projectKey);
  assert.ok(invalid.errors.modules);

  const validCreate = validateProjectForm({
    name: '  CRM Portal ',
    projectKey: ' crm2 ',
    description: 'Customer portal',
    defaultPriority: 'high',
    modules: 'Auth, Leads',
    isEdit: false,
  });
  assert.equal(validCreate.valid, true);
  assert.deepEqual(validCreate.payload, {
    name: 'CRM Portal',
    projectKey: 'CRM2',
    description: 'Customer portal',
    defaultPriority: 'HIGH',
    modules: ['Auth', 'Leads'],
  });

  const validEdit = validateProjectForm({
    name: 'CRM Portal v2',
    projectKey: 'INVALID-IGNORED',
    modules: 'Leads',
    isEdit: true,
  });
  assert.equal(validEdit.valid, true);
  assert.equal(validEdit.payload.projectKey, undefined);
});

test('filterProjectsList filters by search text and status', () => {
  const projects = [
    { id: 1, projectKey: 'TOLII', name: 'TOLII', description: 'Main app', status: 'Active' },
    { id: 2, projectKey: 'CRM', name: 'CRM Portal', description: 'Sales', status: 'Active' },
    { id: 3, projectKey: 'OLD', name: 'Legacy', description: 'Old archive', status: 'Archived' },
  ];

  assert.equal(filterProjectsList(projects, { search: '', status: 'ALL' }).length, 3);
  assert.equal(filterProjectsList(projects, { search: '', status: 'Active' }).length, 2);
  assert.equal(filterProjectsList(projects, { search: '', status: 'Archived' }).length, 1);
  assert.deepEqual(
    filterProjectsList(projects, { search: 'sales', status: 'Active' }).map((p) => p.projectKey),
    ['CRM']
  );
  assert.deepEqual(
    filterProjectsList(projects, { search: 'tolii', status: 'ALL' }).map((p) => p.projectKey),
    ['TOLII']
  );
});

test('getAvailableUsersForProject excludes inactive users and existing project members', () => {
  const users = [
    { id: 1, name: 'Hetal', isActive: true },
    { id: 2, name: 'Kuldip', isActive: true },
    { id: 3, name: 'Inactive', isActive: false },
  ];
  const members = [{ userId: 1, projectRole: 'Project Admin' }];

  const available = getAvailableUsersForProject(users, members);
  assert.deepEqual(
    available.map((u) => u.id),
    [2]
  );
});

test('isLastProjectAdmin detects sole Project Admin accurately', () => {
  const singleAdmin = [
    { userId: 1, projectRole: 'Project Admin' },
    { userId: 2, projectRole: 'Developer' },
  ];
  assert.equal(isLastProjectAdmin(singleAdmin, 1), true);
  assert.equal(isLastProjectAdmin(singleAdmin, 2), false);

  const twoAdmins = [
    { userId: 1, projectRole: 'Project Admin' },
    { userId: 2, projectRole: 'Project Admin' },
  ];
  assert.equal(isLastProjectAdmin(twoAdmins, 1), false);
});

test('permission visibility helpers enforce Global Admin, Project Admin, Developer, Tester, and Viewer rules', () => {
  const globalAdmin = { role: 'Administrator', additionalRole: 'Tester' };
  const projectAdminUser = { role: 'Developer' };
  const devUser = { role: 'Developer' };
  const viewerUser = { role: 'Tester' };

  const projAsPa = { id: 2, myProjectRole: 'Project Admin', capabilities: { canManageMembers: true } };
  const projAsDev = { id: 2, myProjectRole: 'Developer', capabilities: { canManageMembers: false } };
  const projAsViewer = { id: 2, myProjectRole: 'Viewer', capabilities: { canManageMembers: false } };

  assert.equal(isGlobalAdministrator(globalAdmin), true);
  assert.equal(isGlobalAdministrator(devUser), false);

  assert.equal(canSeeProjectsNav(globalAdmin, [projAsDev]), true);
  assert.equal(canSeeProjectsNav(projectAdminUser, [projAsPa]), true);
  assert.equal(canSeeProjectsNav(devUser, [projAsDev]), false);
  assert.equal(canSeeProjectsNav(viewerUser, [projAsViewer]), false);

  assert.equal(canManageProjectMembers(globalAdmin, projAsDev), true);
  assert.equal(canManageProjectMembers(projectAdminUser, projAsPa), true);
  assert.equal(canManageProjectMembers(devUser, projAsDev), false);
  assert.equal(canManageProjectMembers(viewerUser, projAsViewer), false);
});

test('project management API helpers handle create, duplicate key 409, edit, archive, restore, and member operations', async () => {
  const calls = [];
  activeFetch = async (url, init) => {
    calls.push({ url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (url.endsWith('/projects') && init.method === 'POST') {
      const payload = JSON.parse(init.body);
      if (payload.projectKey === 'TOLII') {
        return jsonRes(409, { message: "Project key 'TOLII' already exists." });
      }
      return jsonRes(201, { project: { id: 5, ...payload, status: 'Active' } });
    }
    if (url.endsWith('/projects/5') && init.method === 'PATCH') {
      return jsonRes(200, { project: { id: 5, name: 'CRM v2' } });
    }
    if (url.endsWith('/projects/5/archive') && init.method === 'POST') {
      return jsonRes(200, { project: { id: 5, status: 'Archived' } });
    }
    if (url.endsWith('/projects/5/restore') && init.method === 'POST') {
      return jsonRes(200, { project: { id: 5, status: 'Active' } });
    }
    if (url.endsWith('/projects/5/members') && init.method === 'POST') {
      return jsonRes(201, { member: { id: 10, userId: 2, projectRole: 'Tester' } });
    }
    if (url.endsWith('/projects/5/members/2') && init.method === 'PATCH') {
      return jsonRes(200, { member: { id: 10, userId: 2, projectRole: 'Developer' } });
    }
    if (url.endsWith('/projects/5/members/1') && init.method === 'DELETE') {
      return jsonRes(409, { message: 'Cannot remove the last Project Admin without assigning another Project Admin.' });
    }
    return jsonRes(200, {});
  };

  await assert.rejects(
    () => api.createProject({ name: 'Dup', projectKey: 'TOLII' }),
    (err) => err.status === 409 && /already exists/i.test(err.message)
  );

  const created = await api.createProject({ name: 'CRM', projectKey: 'CRM' });
  assert.equal(created.project.id, 5);

  const updated = await api.updateProject(5, { name: 'CRM v2' });
  assert.equal(updated.project.name, 'CRM v2');

  const archived = await api.archiveProject(5);
  assert.equal(archived.project.status, 'Archived');

  const restored = await api.restoreProject(5);
  assert.equal(restored.project.status, 'Active');

  const added = await api.addProjectMember(5, { userId: 2, projectRole: 'Tester' });
  assert.equal(added.member.projectRole, 'Tester');

  const changed = await api.updateProjectMemberRole(5, 2, { projectRole: 'Developer' });
  assert.equal(changed.member.projectRole, 'Developer');

  await assert.rejects(
    () => api.removeProjectMember(5, 1),
    (err) => err.status === 409 && /last Project Admin/i.test(err.message)
  );
  assert.equal(calls.length, 8);
});
