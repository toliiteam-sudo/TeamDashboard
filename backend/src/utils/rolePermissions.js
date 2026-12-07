const SUPPORTED_ROLES = ['Administrator', 'Developer', 'Tester'];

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

module.exports = {
  SUPPORTED_ROLES,
  getEffectiveRoles,
  hasRole,
};
