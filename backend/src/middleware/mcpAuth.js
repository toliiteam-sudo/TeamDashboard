const crypto = require('crypto');
const { User, McpCredential, McpAuditLog, Project } = require('../models/sql');
const { getJwtSecret } = require('./auth');

const TOKEN_PREFIX_STRING = 'tolii_mcp_';
const ALLOWED_CLIENT_TYPES = new Set(['antigravity', 'opencode', 'opencode-mobile', 'other']);
const ALLOWED_SCOPES = new Set(['read', 'write', 'delete']);

// Sliding-window in-memory rate limit buckets per credential ID (or IP for unauthenticated bursts)
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60 * 1000;

function getMcpRateLimit() {
  const parsed = Number.parseInt(process.env.MCP_RATE_LIMIT_PER_MIN || '120', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 120;
}

function getMcpTokenPepper() {
  const explicit = String(process.env.MCP_TOKEN_PEPPER || '').trim();
  if (explicit) {
    return explicit;
  }
  return `tolii-mcp-pepper:${getJwtSecret()}`;
}

function hashMcpToken(rawToken) {
  const token = String(rawToken || '');
  return crypto
    .createHmac('sha256', getMcpTokenPepper())
    .update(token, 'utf8')
    .digest('hex');
}

function generateRawMcpToken() {
  const secretPart = crypto.randomBytes(32).toString('base64url');
  const rawToken = `${TOKEN_PREFIX_STRING}${secretPart}`;
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, 18),
    tokenHash: hashMcpToken(rawToken),
  };
}

function parseScopes(credential) {
  try {
    const parsed = JSON.parse(credential?.scopesJson || '[]');
    if (!Array.isArray(parsed)) return ['read'];
    const cleaned = parsed.map((s) => String(s || '').trim().toLowerCase()).filter((s) => ALLOWED_SCOPES.has(s));
    return cleaned.length > 0 ? Array.from(new Set(cleaned)) : ['read'];
  } catch {
    return ['read'];
  }
}

function parseAllowedProjectIds(credential) {
  if (!credential?.allowedProjectIdsJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(credential.allowedProjectIdsJson);
    if (!Array.isArray(parsed)) return null;
    const ids = parsed.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0);
    return ids;
  } catch {
    return null;
  }
}

function checkRateLimit(bucketKey) {
  const limit = getMcpRateLimit();
  const now = Date.now();
  if (rateBuckets.size > 1000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (now - v.windowStart >= RATE_WINDOW_MS) {
        rateBuckets.delete(k);
      }
    }
  }
  const entry = rateBuckets.get(bucketKey);
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    rateBuckets.set(bucketKey, { windowStart: now, count: 1 });
    return { allowed: true, remaining: limit - 1 };
  }
  entry.count += 1;
  if (entry.count > limit) {
    return { allowed: false, remaining: 0 };
  }
  return { allowed: true, remaining: limit - entry.count };
}

function extractBearerToken(authHeader) {
  const header = String(authHeader || '').trim();
  if (!header.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = header.slice(7).trim();
  return token || null;
}

async function recordAuthFailure({ reason, clientIp = '' }) {
  try {
    await McpAuditLog.create({
      credentialId: null,
      userId: null,
      projectId: null,
      toolName: 'auth',
      actionType: 'auth',
      targetRef: clientIp ? String(clientIp).slice(0, 64) : '',
      status: 'denied',
      errorMessage: reason,
      durationMs: 0,
    });
  } catch {
    // Non-blocking audit logging
  }
}

/**
 * Pluggable authenticator strategy: currently Bearer token backed by mcp_credentials.
 * Designed so an OAuth 2.1 JWT/introspection strategy can be added cleanly later.
 */
async function authenticateMcpBearer(req) {
  const clientIp = String(req.ip || req.socket?.remoteAddress || '').slice(0, 64);
  const rawToken = extractBearerToken(req.header('Authorization'));

  if (!rawToken) {
    await recordAuthFailure({ reason: 'Missing Bearer token', clientIp });
    return {
      ok: false,
      statusCode: 401,
      message: 'Authentication required. Provide Authorization: Bearer <MCP_TOKEN>.',
    };
  }

  const tokenHash = hashMcpToken(rawToken);
  const credential = await McpCredential.findOne({
    where: { tokenHash },
    include: [{ model: User, as: 'user' }],
  });

  if (!credential) {
    const ipLimit = checkRateLimit(`ip:${clientIp || 'unknown'}`);
    await recordAuthFailure({ reason: 'Invalid MCP token', clientIp });
    if (!ipLimit.allowed) {
      return { ok: false, statusCode: 429, message: 'Too many authentication attempts.' };
    }
    return { ok: false, statusCode: 401, message: 'Invalid MCP credential.' };
  }

  const expectedBuf = Buffer.from(credential.tokenHash, 'hex');
  const actualBuf = Buffer.from(tokenHash, 'hex');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    await recordAuthFailure({ reason: 'Token digest mismatch', clientIp });
    return { ok: false, statusCode: 401, message: 'Invalid MCP credential.' };
  }

  if (credential.revokedAt) {
    await recordAuthFailure({ reason: `Revoked credential #${credential.id}`, clientIp });
    return { ok: false, statusCode: 401, message: 'MCP credential has been revoked.' };
  }

  if (credential.expiresAt && new Date(credential.expiresAt).getTime() <= Date.now()) {
    await recordAuthFailure({ reason: `Expired credential #${credential.id}`, clientIp });
    return { ok: false, statusCode: 401, message: 'MCP credential has expired.' };
  }

  if (!credential.user || !credential.user.isActive) {
    await recordAuthFailure({ reason: `Inactive user for credential #${credential.id}`, clientIp });
    return { ok: false, statusCode: 401, message: 'User account associated with MCP credential is inactive.' };
  }

  const rateResult = checkRateLimit(`cred:${credential.id}`);
  if (!rateResult.allowed) {
    return { ok: false, statusCode: 429, message: 'MCP rate limit exceeded. Retry shortly.' };
  }

  const scopes = parseScopes(credential);
  const allowedProjectIds = parseAllowedProjectIds(credential);

  credential
    .update({
      lastUsedAt: new Date(),
      lastUsedIp: clientIp,
    })
    .catch(() => {});

  return {
    ok: true,
    mcpContext: {
      credentialId: credential.id,
      credentialName: credential.name,
      clientType: credential.clientType,
      user: credential.user,
      scopes,
      allowedProjectIds,
      clientIp,
    },
  };
}

async function authenticateMcpMiddleware(req, res, next) {
  try {
    if (String(process.env.MCP_ENABLED || 'true').toLowerCase() === 'false') {
      return res.status(503).json({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'MCP endpoint is currently disabled.' },
        id: null,
      });
    }

    const result = await authenticateMcpBearer(req);
    if (!result.ok) {
      return res
        .status(result.statusCode)
        .set('WWW-Authenticate', 'Bearer realm="TOLII MCP"')
        .json({
          jsonrpc: '2.0',
          error: { code: -32001, message: result.message },
          id: null,
        });
    }

    req.user = result.mcpContext.user;
    req.mcpContext = result.mcpContext;
    return next();
  } catch (err) {
    const code = err?.parent?.code || err?.original?.code;
    if (code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: 'MCP tables not initialized in MySQL yet. Run 202612210001-create-mcp-tables.js migration.',
        },
        id: null,
      });
    }
    return next(err);
  }
}

function assertMcpScope(mcpContext, requiredScope) {
  const scopes = mcpContext?.scopes || [];
  if (requiredScope === 'read') {
    if (scopes.includes('read') || scopes.includes('write') || scopes.includes('delete')) {
      return;
    }
  } else if (requiredScope === 'write') {
    if (scopes.includes('write') || scopes.includes('delete')) {
      return;
    }
  } else if (requiredScope === 'delete') {
    if (scopes.includes('delete')) {
      return;
    }
  }
  const err = new Error(`MCP credential lacks required '${requiredScope}' scope.`);
  err.statusCode = 403;
  throw err;
}

function isProjectAllowedByCredential(mcpContext, projectId) {
  if (!mcpContext || mcpContext.allowedProjectIds === null || mcpContext.allowedProjectIds === undefined) {
    return true;
  }
  return mcpContext.allowedProjectIds.includes(Number(projectId));
}

function assertProjectAllowedByCredential(mcpContext, projectId) {
  if (!isProjectAllowedByCredential(mcpContext, projectId)) {
    const err = new Error('This MCP credential is not authorized for the requested project.');
    err.statusCode = 403;
    throw err;
  }
}

async function createCredentialRecord({
  userId,
  name,
  clientType = 'other',
  scopes = ['read', 'write'],
  allowedProjectIdentifiers = [],
  expiresDays = null,
  createdById = null,
}) {
  const user = await User.findByPk(userId);
  if (!user || !user.isActive) {
    throw new Error('Target user not found or inactive.');
  }

  const normalizedClientType = ALLOWED_CLIENT_TYPES.has(clientType) ? clientType : 'other';
  const normalizedScopes = Array.from(
    new Set(
      (Array.isArray(scopes) ? scopes : ['read', 'write'])
        .map((s) => String(s || '').trim().toLowerCase())
        .filter((s) => ALLOWED_SCOPES.has(s))
    )
  );
  if (normalizedScopes.length === 0) {
    throw new Error('At least one valid scope (read, write, delete) is required.');
  }

  let allowedProjectIdsJson = null;
  if (Array.isArray(allowedProjectIdentifiers) && allowedProjectIdentifiers.length > 0) {
    const resolvedIds = [];
    for (const rawIdent of allowedProjectIdentifiers) {
      const cleaned = String(rawIdent || '').trim();
      if (!cleaned) continue;
      let project = null;
      if (/^\d+$/.test(cleaned)) {
        project = await Project.findByPk(Number(cleaned));
      } else {
        project = await Project.findOne({ where: { projectKey: cleaned.toUpperCase() } });
      }
      if (!project) {
        throw new Error(`Project '${cleaned}' not found.`);
      }
      resolvedIds.push(project.id);
    }
    if (resolvedIds.length > 0) {
      allowedProjectIdsJson = JSON.stringify(Array.from(new Set(resolvedIds)));
    }
  }

  let expiresAt = null;
  if (expiresDays !== null && expiresDays !== undefined && Number(expiresDays) > 0) {
    expiresAt = new Date(Date.now() + Number(expiresDays) * 24 * 60 * 60 * 1000);
  }

  const { rawToken, tokenPrefix, tokenHash } = generateRawMcpToken();

  const credential = await McpCredential.create({
    name: String(name || 'MCP Client').trim().slice(0, 120),
    clientType: normalizedClientType,
    tokenPrefix,
    tokenHash,
    userId: user.id,
    scopesJson: JSON.stringify(normalizedScopes),
    allowedProjectIdsJson,
    expiresAt,
    createdById: createdById || user.id,
  });

  return {
    credential,
    rawToken,
    user,
  };
}

module.exports = {
  ALLOWED_CLIENT_TYPES,
  ALLOWED_SCOPES,
  hashMcpToken,
  generateRawMcpToken,
  parseScopes,
  parseAllowedProjectIds,
  extractBearerToken,
  authenticateMcpBearer,
  authenticateMcpMiddleware,
  assertMcpScope,
  isProjectAllowedByCredential,
  assertProjectAllowedByCredential,
  createCredentialRecord,
};
