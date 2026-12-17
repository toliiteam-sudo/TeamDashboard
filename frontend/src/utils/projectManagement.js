import { DEFAULT_PROJECT_MODULES } from './projectSelection.js';

export const PROJECT_ROLES = ['Project Admin', 'Developer', 'Tester', 'Viewer'];
export const PROJECT_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

export function normalizeProjectKey(raw = '') {
  return String(raw || '').trim().toUpperCase();
}

export function parseModulesInput(raw) {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((m) => String(m || '').trim()).filter(Boolean))];
  }
  return [
    ...new Set(
      String(raw || '')
        .split(/[,\n]+/)
        .map((m) => m.trim())
        .filter(Boolean)
    ),
  ];
}

export function validateProjectForm({
  name = '',
  projectKey = '',
  description = '',
  defaultPriority = 'MEDIUM',
  modules = DEFAULT_PROJECT_MODULES,
  isEdit = false,
} = {}) {
  const errors = {};
  const cleanName = String(name || '').trim();
  const cleanKey = normalizeProjectKey(projectKey);
  const cleanPriority = String(defaultPriority || 'MEDIUM').trim().toUpperCase();
  const cleanModules = parseModulesInput(modules);

  if (!cleanName) {
    errors.name = 'Project name is required.';
  } else if (cleanName.length > 120) {
    errors.name = 'Project name must be 120 characters or fewer.';
  }

  if (!isEdit) {
    if (!/^[A-Z0-9]{2,16}$/.test(cleanKey)) {
      errors.projectKey = 'Project key must be 2 to 16 uppercase letters or numbers (A-Z, 0-9).';
    }
  }

  if (!PROJECT_PRIORITIES.includes(cleanPriority)) {
    errors.defaultPriority = 'Select a valid default priority.';
  }

  if (cleanModules.length === 0) {
    errors.modules = 'At least one module is required.';
  } else if (cleanModules.some((m) => m.length > 100)) {
    errors.modules = 'Each module name must be 100 characters or fewer.';
  }

  const valid = Object.keys(errors).length === 0;
  const payload = {
    name: cleanName,
    ...(isEdit ? {} : { projectKey: cleanKey }),
    description: String(description || '').trim(),
    defaultPriority: cleanPriority,
    modules: cleanModules,
  };

  return { valid, errors, payload };
}

export function filterProjectsList(projects = [], { search = '', status = 'ALL' } = {}) {
  const q = String(search || '').trim().toLowerCase();
  const statusFilter = String(status || 'ALL').trim();

  return (Array.isArray(projects) ? projects : []).filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) {
      return false;
    }
    if (!q) return true;
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.projectKey || '').toLowerCase().includes(q) ||
      String(p.description || '').toLowerCase().includes(q)
    );
  });
}

export function getAvailableUsersForProject(allUsers = [], members = []) {
  const memberIds = new Set(
    (Array.isArray(members) ? members : []).map((m) => String(m.userId ?? m.user?._id ?? m.user?.id))
  );
  return (Array.isArray(allUsers) ? allUsers : []).filter(
    (u) => u.isActive !== false && !memberIds.has(String(u.id ?? u._id))
  );
}

export function isLastProjectAdmin(members = [], targetUserId) {
  const list = Array.isArray(members) ? members : [];
  const admins = list.filter((m) => m.projectRole === 'Project Admin');
  if (admins.length !== 1) return false;
  return String(admins[0].userId ?? admins[0].user?._id ?? admins[0].user?.id) === String(targetUserId);
}

export function isGlobalAdministrator(user) {
  const roles = Array.isArray(user?.roles)
    ? user.roles
    : user?.role
    ? [user.role, ...(user.additionalRole ? [user.additionalRole] : [])]
    : [];
  return roles.includes('Administrator');
}

export function canManageProjectMembers(user, project) {
  if (!project) return false;
  return (
    isGlobalAdministrator(user) ||
    Boolean(project.capabilities?.canManageMembers) ||
    project.myProjectRole === 'Project Admin'
  );
}

export function canSeeProjectsNav(user, projects = []) {
  if (isGlobalAdministrator(user)) return true;
  return (Array.isArray(projects) ? projects : []).some((p) => canManageProjectMembers(user, p));
}
