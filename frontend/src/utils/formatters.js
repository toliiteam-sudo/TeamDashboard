export const APP_TIMEZONE = 'Asia/Kolkata';

export const TICKET_TYPES = [
  'Epic',
  'Story',
  'Task',
  'Subtask',
  'Bug',
  'Feature',
  'Suggestion',
  'QA',
];

export const LINK_TYPE_OPTIONS = [
  { value: 'relates_to', label: 'Relates to' },
  { value: 'blocks', label: 'Blocks' },
  { value: 'is_blocked_by', label: 'Is blocked by' },
  { value: 'duplicates', label: 'Duplicates' },
];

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

export function formatFullDate(dateValue, { utcDateOnly = false } = {}) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: utcDateOnly ? 'UTC' : APP_TIMEZONE,
  });
}

export function formatDateTime(dateValue) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: APP_TIMEZONE,
    }) +
    ' · ' +
    d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: APP_TIMEZONE,
    })
  );
}

export function formatShortDateTime(dateValue) {
  if (!dateValue) return '—';
  const d = new Date(dateValue);
  if (Number.isNaN(d.getTime())) return '—';
  return (
    d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: APP_TIMEZONE,
    }) +
    ', ' +
    d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: APP_TIMEZONE,
    })
  );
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
