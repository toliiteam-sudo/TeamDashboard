export function hasRole(user, role) {
  if (!user || !role) return false;
  if (Array.isArray(user.roles)) {
    return user.roles.includes(role);
  }
  return user.role === role;
}

export function isUserAssigned(ticket, user) {
  if (!ticket || !user) return false;
  const userId = String(user._id || user.id || '');
  if (!userId) return false;
  return (ticket.assignees || []).some(
    (a) => String(a?._id || a?.id || a) === userId
  );
}
