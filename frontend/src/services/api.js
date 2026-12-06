const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const API_BASE = `${API_ORIGIN}/api`;

export const resolveAssetUrl = (url) => {
  if (!url || url === '#' || url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  return `${API_ORIGIN}${url}`;
};

export const getTicketAttachmentUrl = (ticketId, attachment, { download = false } = {}) => {
  const attId = attachment?.id || attachment?._id;
  if (ticketId && attId && /^\d+$/.test(String(attId))) {
    const base = `${API_BASE}/tickets/${encodeURIComponent(ticketId)}/attachments/${attId}`;
    return download ? `${base}?download=1` : base;
  }
  const resolved = resolveAssetUrl(attachment?.url);
  if (download && resolved && resolved !== '#') {
    const joiner = resolved.includes('?') ? '&' : '?';
    return `${resolved}${joiner}download=1`;
  }
  return resolved;
};

const getToken = () => localStorage.getItem('tolii_token');

export async function fetchAuthorizedBlob(url, options = {}) {
  const targetUrl = resolveAssetUrl(url);
  if (!targetUrl || targetUrl === '#') {
    throw new Error('Attachment URL is unavailable.');
  }

  const token = getToken();
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(targetUrl, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const error = new Error(
      data.message ||
        (res.status === 404
          ? 'Attachment file is missing or unavailable.'
          : `Unable to load attachment (${res.status}).`)
    );
    error.status = res.status;
    throw error;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new Error('Attachment file is unavailable.');
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  return { blob, blobUrl, contentType };
}

async function request(path, options = {}) {
  const token = getToken();
  const isFormData = options.body instanceof FormData;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.message || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  login: (credentials) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    }),
  getMe: () => request('/auth/me'),
  getDashboard: () => request('/dashboard'),
  getUsers: () => request('/users'),
  getTeamOverview: () => request('/users/team'),
  inviteMember: (payload) =>
    request('/users/invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getNotifications: () => request('/users/notifications'),
  markNotificationRead: (id) =>
    request(`/users/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    request('/users/notifications/read-all', { method: 'PATCH' }),
  getReleases: () => request('/releases'),
  getRelease: (id) => request(`/releases/${id}`),
  createRelease: (payload) =>
    request('/releases', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  archiveRelease: (id) =>
    request(`/releases/${id}/archive`, { method: 'PATCH' }),
  getSettings: () => request('/settings'),
  updateSettings: (payload) =>
    request('/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updateProfile: (payload) =>
    request('/users/profile', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  updateMemberRole: (id, role) =>
    request(`/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  getTickets: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
        qs.set(k, v);
      }
    });
    const query = qs.toString();
    return request(`/tickets${query ? `?${query}` : ''}`);
  },
  getTicket: (id) => request(`/tickets/${id}`),
  createTicket: (payload) =>
    request('/tickets', {
      method: 'POST',
      body: payload instanceof FormData ? payload : JSON.stringify(payload),
    }),
  addComment: (id, payload) =>
    request(`/tickets/${id}/comments`, {
      method: 'POST',
      body: payload instanceof FormData ? payload : JSON.stringify(payload),
    }),
  uploadTicketAttachments: (id, formData) =>
    request(`/tickets/${id}/attachments`, {
      method: 'POST',
      body: formData,
    }),
  updateTicketStatus: (id, status) =>
    request(`/tickets/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  updateTicket: (id, payload) =>
    request(`/tickets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTicket: (id) =>
    request(`/tickets/${id}`, {
      method: 'DELETE',
    }),
};
