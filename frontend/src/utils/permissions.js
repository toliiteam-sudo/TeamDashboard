export function hasRole(user, role) {
  if (!user || !role) return false;
  if (Array.isArray(user.roles)) {
    return user.roles.includes(role);
  }
  return user.role === role;
}
