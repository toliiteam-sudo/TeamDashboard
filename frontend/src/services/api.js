import { isProjectScopedPath } from '../utils/projectSelection.js';

const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const API_BASE = `${API_ORIGIN}/api`;

let currentActiveProjectId = null;

export const setActiveProjectId = (projectId) => {
  currentActiveProjectId =
    projectId !== null && projectId !== undefined && String(projectId).trim() !== ''
      ? String(projectId)
      : null;
};

export const getActiveProjectId = () => currentActiveProjectId;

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

const TRANSIENT_STATUS_CODES = new Set([502, 503, 504]);
const DEFAULT_TIMEOUT_MS = 20000;
const RETRY_DELAYS_MS = [1200, 2500];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const isNetworkFailure = (err) =>
  err?.name === 'AbortError' || err?.name === 'TypeError' || err instanceof TypeError;

function toUserFriendlyError(err, status) {
  if (err?.name === 'AbortError') {
    const timeoutErr = new Error(
      'The server took too long to respond (it may be waking up). Please try again in a few seconds.'
    );
    timeoutErr.status = 504;
    timeoutErr.isTransient = true;
    return timeoutErr;
  }

  if (err?.name === 'TypeError' || err instanceof TypeError) {
    const netErr = new Error(
      'Unable to connect to the server. If the backend is waking up or your network dropped, please wait a few seconds and try again.'
    );
    netErr.status = 0;
    netErr.isTransient = true;
    return netErr;
  }

  if (TRANSIENT_STATUS_CODES.has(status)) {
    const proxyErr = new Error(
      `Server is temporarily waking up or unavailable (HTTP ${status}). Please try again in a few seconds.`
    );
    proxyErr.status = status;
    proxyErr.isTransient = true;
    return proxyErr;
  }

  return err;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  if (options.signal) {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(url, options = {}, { allowRetry = false, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const maxAttempts = allowRetry ? 1 + RETRY_DELAYS_MS.length : 1;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const res = await fetchWithTimeout(url, options, timeoutMs);
      if (TRANSIENT_STATUS_CODES.has(res.status) && attempt < maxAttempts - 1) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      return res;
    } catch (err) {
      if (options.signal?.aborted) {
        throw err;
      }
      if (isNetworkFailure(err) && attempt < maxAttempts - 1) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      throw toUserFriendlyError(err, 0);
    }
  }
}

export async function fetchAuthorizedBlob(url, options = {}) {
  const targetUrl = resolveAssetUrl(url);
  if (!targetUrl || targetUrl === '#') {
    throw new Error('Attachment URL is unavailable.');
  }

  const token = getToken();
  const apiRelPath = targetUrl.startsWith(API_BASE) ? targetUrl.slice(API_BASE.length) : '';
  const shouldAttachProject =
    Boolean(currentActiveProjectId) &&
    Boolean(apiRelPath) &&
    isProjectScopedPath(apiRelPath) &&
    !options.skipProjectHeader;
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(shouldAttachProject ? { 'X-Project-Id': String(currentActiveProjectId) } : {}),
    ...(options.headers || {}),
  };

  const method = (options.method || 'GET').toUpperCase();
  const res = await fetchWithRetry(
    targetUrl,
    { ...options, headers },
    { allowRetry: method === 'GET' || method === 'HEAD' }
  );

  if (!res.ok) {
    if (TRANSIENT_STATUS_CODES.has(res.status)) {
      throw toUserFriendlyError(null, res.status);
    }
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
  const {
    retry,
    timeoutMs,
    projectId: explicitProjectId,
    skipProjectHeader = false,
    ...fetchOptions
  } = options;
  const token = getToken();
  const isFormData = fetchOptions.body instanceof FormData;
  const method = (fetchOptions.method || 'GET').toUpperCase();
  const allowRetry = typeof retry === 'boolean' ? retry : method === 'GET' || method === 'HEAD';

  const resolvedProjectId =
    explicitProjectId !== undefined
      ? explicitProjectId
      : !skipProjectHeader && isProjectScopedPath(path)
      ? currentActiveProjectId
      : null;

  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(resolvedProjectId ? { 'X-Project-Id': String(resolvedProjectId) } : {}),
    ...(fetchOptions.headers || {}),
  };

  const res = await fetchWithRetry(
    `${API_BASE}${path}`,
    {
      ...fetchOptions,
      headers,
    },
    { allowRetry, timeoutMs }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (TRANSIENT_STATUS_CODES.has(res.status) && !data.message) {
      throw toUserFriendlyError(null, res.status);
    }
    const error = new Error(data.message || `Request failed (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  warmUp: () =>
    fetchWithTimeout(`${API_BASE}/health`, { method: 'GET' }, 15000).catch(() => null),
  login: (credentials) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
      retry: true,
      timeoutMs: 25000,
    }),
  getGoogleAuthConfig: () => request('/auth/google-config'),
  loginWithGoogle: (credential) =>
    request('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
      timeoutMs: 25000,
    }),
  getMe: () => request('/auth/me'),
  getProjects: (params = {}, options = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    const query = qs.toString();
    return request(`/projects${query ? `?${query}` : ''}`, {
      ...options,
      skipProjectHeader: true,
    });
  },
  getProject: (id, options = {}) =>
    request(`/projects/${id}`, { ...options, skipProjectHeader: true }),
  createProject: (payload) =>
    request('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipProjectHeader: true,
    }),
  updateProject: (id, payload) =>
    request(`/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      skipProjectHeader: true,
    }),
  archiveProject: (id) =>
    request(`/projects/${id}/archive`, { method: 'POST', skipProjectHeader: true }),
  restoreProject: (id) =>
    request(`/projects/${id}/restore`, { method: 'POST', skipProjectHeader: true }),
  getProjectMembers: (id, options = {}) =>
    request(`/projects/${id}/members`, { ...options, skipProjectHeader: true }),
  addProjectMember: (id, payload) =>
    request(`/projects/${id}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
      skipProjectHeader: true,
    }),
  updateProjectMemberRole: (id, userId, payload) =>
    request(`/projects/${id}/members/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
      skipProjectHeader: true,
    }),
  removeProjectMember: (id, userId, payload) =>
    request(`/projects/${id}/members/${userId}`, {
      method: 'DELETE',
      ...(payload ? { body: JSON.stringify(payload) } : {}),
      skipProjectHeader: true,
    }),
  getDashboard: (options = {}) => request('/dashboard', options),
  getUsers: (params = {}, options = {}) => {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set('projectId', params.projectId);
    const query = qs.toString();
    return request(`/users${query ? `?${query}` : ''}`, {
      ...options,
      ...(params.projectId ? { projectId: params.projectId } : {}),
    });
  },
  getTeamOverview: (options = {}) => request('/users/team', options),
  inviteMember: (payload) =>
    request('/users/invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getNotifications: (params = {}, options = {}) => {
    const qs = new URLSearchParams();
    if (params.projectId) qs.set('projectId', params.projectId);
    const query = qs.toString();
    return request(`/users/notifications${query ? `?${query}` : ''}`, {
      ...options,
      ...(params.projectId ? { projectId: params.projectId } : {}),
    });
  },
  markNotificationRead: (id, options = {}) =>
    request(`/users/notifications/${id}/read`, { method: 'PATCH', ...options }),
  markAllNotificationsRead: (options = {}) =>
    request('/users/notifications/read-all', { method: 'PATCH', ...options }),
  getReleases: (options = {}) => request('/releases', options),
  getRelease: (id, options = {}) => request(`/releases/${id}`, options),
  createRelease: (payload, options = {}) =>
    request('/releases', {
      method: 'POST',
      body: JSON.stringify(payload),
      ...options,
    }),
  archiveRelease: (id, options = {}) =>
    request(`/releases/${id}/archive`, { method: 'PATCH', ...options }),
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
  updateMemberRole: (id, role, additionalRole = null, whatsappPhone) =>
    request(`/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({
        role,
        additionalRole,
        ...(whatsappPhone !== undefined ? { whatsappPhone } : {}),
      }),
    }),
  getTickets: (params = {}, options = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'ALL') {
        qs.set(k, v);
      }
    });
    const query = qs.toString();
    return request(`/tickets${query ? `?${query}` : ''}`, options);
  },
  getTicket: (id, options = {}) => request(`/tickets/${id}`, options),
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
  addTicketLink: (id, payload) =>
    request(`/tickets/${id}/links`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  removeTicketLink: (id, linkId) =>
    request(`/tickets/${id}/links/${linkId}`, {
      method: 'DELETE',
    }),
  deleteTicket: (id) =>
    request(`/tickets/${id}`, {
      method: 'DELETE',
    }),
  getWhatsappStatus: (options = {}) => request('/whatsapp/status', options),
  connectWhatsapp: () => request('/whatsapp/connect', { method: 'POST' }),
  disconnectWhatsapp: () => request('/whatsapp/disconnect', { method: 'POST' }),
  getWhatsappGroups: () => request('/whatsapp/groups'),
  updateWhatsappConfig: (payload, options = {}) =>
    request('/whatsapp/config', {
      method: 'PATCH',
      body: JSON.stringify(payload),
      ...options,
    }),
  sendWhatsappTest: (payload = {}, options = {}) =>
    request('/whatsapp/test', {
      method: 'POST',
      body: JSON.stringify(payload),
      ...options,
    }),
  retryWhatsappOutbox: (id, options = {}) =>
    request(`/whatsapp/outbox/${id}/retry`, { method: 'POST', ...options }),
  getMcpCredentials: (options = {}) =>
    request('/mcp-credentials', { ...options, skipProjectHeader: true }),
  createMcpCredential: (payload) =>
    request('/mcp-credentials', {
      method: 'POST',
      body: JSON.stringify(payload),
      skipProjectHeader: true,
    }),
  rotateMcpCredential: (id) =>
    request(`/mcp-credentials/${id}/rotate`, {
      method: 'POST',
      skipProjectHeader: true,
    }),
  revokeMcpCredential: (id) =>
    request(`/mcp-credentials/${id}/revoke`, {
      method: 'POST',
      skipProjectHeader: true,
    }),
};
