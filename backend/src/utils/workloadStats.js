/**
 * Computes per-member and workspace-level workload metrics from serialized tickets.
 * Guarantees:
 * - Each ticket is counted at most once per assigned member (deduplicated by ticket id).
 * - Completed tasks (DONE / VERIFIED) persist in completedTasks & totalTasks instead of dropping to 0.
 * - Workspace totals reflect distinct tickets rather than summing across assignees.
 */
function buildMemberWorkload(users, tickets, referenceNow = new Date()) {
  const refDate = new Date(referenceNow);
  refDate.setUTCHours(0, 0, 0, 0);

  // Deduplicate input tickets by primary id in case an upstream join produced duplicates.
  const distinctTicketsMap = new Map();
  for (const t of tickets || []) {
    if (!t || t.status === 'DRAFT' || t.isDraft) continue;
    const key = String(t.id ?? t._id ?? t.ticketId);
    if (!distinctTicketsMap.has(key)) {
      distinctTicketsMap.set(key, t);
    }
  }
  const distinctTickets = Array.from(distinctTicketsMap.values());

  const members = (users || []).map((u) => {
    const uid = String(u.id ?? u._id);
    const assignedMap = new Map();

    for (const t of distinctTickets) {
      const assignees = Array.isArray(t.assignees) ? t.assignees : [];
      const isAssignedToUser = assignees.some((a) => a && String(a.id ?? a._id) === uid);
      if (isAssignedToUser) {
        const ticketKey = String(t.id ?? t._id ?? t.ticketId);
        if (!assignedMap.has(ticketKey)) {
          assignedMap.set(ticketKey, t);
        }
      }
    }

    const assignedTickets = Array.from(assignedMap.values());
    let todo = 0;
    let inProgress = 0;
    let done = 0;
    let verified = 0;
    let overdue = 0;

    for (const t of assignedTickets) {
      if (t.status === 'TODO') todo += 1;
      else if (t.status === 'IN PROGRESS') inProgress += 1;
      else if (t.status === 'DONE') done += 1;
      else if (t.status === 'VERIFIED') verified += 1;

      if (t.deadline && new Date(t.deadline) < refDate && t.status !== 'VERIFIED') {
        overdue += 1;
      }
    }

    const activeTasks = todo + inProgress;
    const completedTasks = done + verified;
    const totalTasks = assignedTickets.length;

    return {
      user: u,
      stats: {
        assigned: totalTasks,
        activeTasks,
        completedTasks,
        totalTasks,
        todo,
        inProgress,
        done,
        verified,
        overdue,
      },
    };
  });

  members.sort((a, b) => {
    if (b.stats.totalTasks !== a.stats.totalTasks) {
      return b.stats.totalTasks - a.stats.totalTasks;
    }
    if (b.stats.completedTasks !== a.stats.completedTasks) {
      return b.stats.completedTasks - a.stats.completedTasks;
    }
    return Number(a.user.id || 0) - Number(b.user.id || 0);
  });

  const activeTickets = distinctTickets.filter(
    (t) => t.status === 'TODO' || t.status === 'IN PROGRESS'
  ).length;
  const completedTickets = distinctTickets.filter(
    (t) => t.status === 'DONE' || t.status === 'VERIFIED'
  ).length;

  return {
    members,
    distinctTickets,
    summary: {
      totalTickets: distinctTickets.length,
      activeTickets,
      completedTickets,
    },
  };
}

module.exports = { buildMemberWorkload };
