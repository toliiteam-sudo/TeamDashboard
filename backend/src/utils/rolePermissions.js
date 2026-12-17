const SUPPORTED_ROLES = ['Administrator', 'Developer', 'Tester'];
const PROJECT_ROLES = ['Project Admin', 'Developer', 'Tester', 'Viewer'];

function getEffectiveRoles(user) {
  if (!user) return [];
  const roles = new Set();
  if (user.role && SUPPORTED_ROLES.includes(user.role)) {
    roles.add(user.role);
  }
  if (user.additionalRole && SUPPORTED_ROLES.includes(user.additionalRole)) {
    roles.add(user.additionalRole);
  }
  return Array.from(roles);
}

function hasRole(user, role) {
  if (!user || !role) return false;
  if (Array.isArray(user.roles)) {
    return user.roles.includes(role);
  }
  return getEffectiveRoles(user).includes(role);
}

function isGlobalAdmin(user) {
  return hasRole(user, 'Administrator');
}

function getEffectiveProjectCapabilities(user, membership) {
  const globalAdmin = isGlobalAdmin(user);
  const projectRole = membership?.projectRole || null;
  const isMember = Boolean(projectRole);
  const canAccess = globalAdmin || isMember;
  const canVerifyQa = canAccess && (hasRole(user, 'Tester') || projectRole === 'Tester');

  return {
    isGlobalAdmin: globalAdmin,
    projectRole,
    canRead: canAccess,
    canManageProject: globalAdmin,
    canArchiveOrRestore: globalAdmin,
    canManageMembers: globalAdmin || projectRole === 'Project Admin',
    canManageProjectSettings: globalAdmin || projectRole === 'Project Admin',
    canWriteWork:
      globalAdmin ||
      projectRole === 'Project Admin' ||
      projectRole === 'Developer' ||
      projectRole === 'Tester',
    canTransitionDev:
      globalAdmin || projectRole === 'Project Admin' || projectRole === 'Developer',
    canVerifyQa,
    canDeleteTicket: globalAdmin || projectRole === 'Project Admin',
  };
}

function hasProjectRole(user, membership, ...roles) {
  if (isGlobalAdmin(user)) return true;
  if (!membership?.projectRole) return false;
  return roles.includes(membership.projectRole);
}

module.exports = {
  SUPPORTED_ROLES,
  PROJECT_ROLES,
  getEffectiveRoles,
  hasRole,
  isGlobalAdmin,
  getEffectiveProjectCapabilities,
  hasProjectRole,
};
