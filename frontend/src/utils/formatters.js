export function formatShortDate(dateValue) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function isTicketOverdue(ticket) {
  if (!ticket?.deadline || ticket.status === 'VERIFIED') return false;
  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  return new Date(ticket.deadline) < startOfToday;
}

export function formatDeadlineRelative(ticket) {
  if (!ticket?.deadline) return '—';
  const d = new Date(ticket.deadline);
  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday);
  endOfToday.setUTCHours(23, 59, 59, 999);

  if (d < startOfToday && ticket.status !== 'VERIFIED') {
    return { text: 'Overdue', tone: 'red' };
  }
  if (d >= startOfToday && d <= endOfToday) {
    return { text: 'Today', tone: 'orange' };
  }
  return { text: formatShortDate(ticket.deadline), tone: 'muted' };
}

export function formatFileSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
