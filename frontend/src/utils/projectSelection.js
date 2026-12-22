export const DEFAULT_PROJECT_MODULES = [
  'Authentication',
  'Booking',
  'Payments',
  'Activities',
  'Community',
  'Cafe',
  'Profile',
  'Notifications',
];

export function getProjectStorageKey(user) {
  const uid = user?._id || user?.id;
  return uid ? `tolii_active_project_id_${uid}` : 'tolii_active_project_id';
}

export function selectInitialProject(projects = [], savedProjectId = null) {
  if (!Array.isArray(projects) || projects.length === 0) return null;

  if (savedProjectId !== null && savedProjectId !== undefined && String(savedProjectId).trim() !== '') {
    const matched = projects.find((p) => String(p.id ?? p._id) === String(savedProjectId));
    if (matched) return matched;
  }

  const tolii = projects.find((p) => String(p.projectKey || '').toUpperCase() === 'TOLII');
  if (tolii) return tolii;

  const firstActive = projects.find((p) => p.status !== 'Archived');
  return firstActive || projects[0];
}

const GLOBAL_OR_PUBLIC_PREFIXES = [
  '/health',
  '/auth/',
  '/projects',
  '/settings',
  '/mcp-credentials',
  '/users/invite',
  '/users/profile',
  '/whatsapp/connect',
  '/whatsapp/disconnect',
  '/whatsapp/groups',
];

export function isProjectScopedPath(path = '') {
  const raw = String(path || '');
  const [cleanPath, query = ''] = raw.split('?');
  if (!cleanPath) return false;

  if (GLOBAL_OR_PUBLIC_PREFIXES.some((prefix) => cleanPath === prefix || cleanPath.startsWith(prefix))) {
    return false;
  }
  if (/^\/users\/\d+\/role$/.test(cleanPath)) {
    return false;
  }

  return (
    cleanPath === '/dashboard' ||
    cleanPath.startsWith('/tickets') ||
    cleanPath.startsWith('/releases') ||
    cleanPath === '/users/team' ||
    cleanPath.startsWith('/users/notifications') ||
    (cleanPath === '/users' && /(?:^|&)projectId=/.test(query)) ||
    cleanPath === '/whatsapp/status' ||
    cleanPath === '/whatsapp/config' ||
    cleanPath === '/whatsapp/test' ||
    cleanPath.startsWith('/whatsapp/outbox/')
  );
}

export function getProjectCapabilities(user, project) {
  const roles = Array.isArray(user?.roles)
    ? user.roles
    : user?.role
    ? [user.role, ...(user.additionalRole ? [user.additionalRole] : [])]
    : [];

  const isGlobalAdmin = roles.includes('Administrator');
  const isGlobalTester = roles.includes('Tester');
  const projectRole = project?.myProjectRole || null;
  const isArchived = project?.status === 'Archived';
  const backendCaps = project?.capabilities || {};

  const isProjectAdmin = Boolean(backendCaps.canManageMembers) || isGlobalAdmin || projectRole === 'Project Admin';
  const isDeveloper = projectRole === 'Developer';
  const isTester = Boolean(backendCaps.canVerifyQa) || isGlobalTester || projectRole === 'Tester';
  const isViewer = !isGlobalAdmin && projectRole === 'Viewer';

  const canRead = Boolean(project) && (backendCaps.canRead !== undefined ? Boolean(backendCaps.canRead) : isGlobalAdmin || Boolean(projectRole));
  const canWriteBase =
    backendCaps.canWriteWork !== undefined
      ? Boolean(backendCaps.canWriteWork)
      : isGlobalAdmin || projectRole === 'Project Admin' || projectRole === 'Developer' || projectRole === 'Tester';

  return {
    isGlobalAdmin,
    isProjectAdmin,
    isDeveloper,
    isTester,
    isViewer,
    projectRole,
    isArchived,
    canRead,
    canWriteWork: !isArchived && canWriteBase,
    canVerifyQa: !isArchived && !isViewer && isTester,
    canDeleteTicket: !isArchived && (backendCaps.canDeleteTicket !== undefined ? Boolean(backendCaps.canDeleteTicket) : isProjectAdmin),
    canManageMembers: !isArchived && isProjectAdmin,
    canManageProject: isGlobalAdmin,
    canManageWhatsapp: !isArchived && isProjectAdmin,
  };
}
