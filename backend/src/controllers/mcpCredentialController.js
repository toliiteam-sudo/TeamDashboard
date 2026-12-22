const { User, Project, McpCredential, McpAuditLog } = require('../models/sql');
const {
  ALLOWED_CLIENT_TYPES,
  ALLOWED_SCOPES,
  createCredentialRecord,
  generateRawMcpToken,
  parseScopes,
  parseAllowedProjectIds,
} = require('../middleware/mcpAuth');

function resolvePublicMcpEndpointUrl(req) {
  const configuredApiUrl = String(process.env.PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (configuredApiUrl) {
    return `${configuredApiUrl}/mcp`;
  }
  const host = req.get('host');
  if (host) {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    return `${proto}://${host}/mcp`;
  }
  return 'https://dashboard-api.tolii.in/mcp';
}

function getCredentialStatus(credential) {
  if (credential.revokedAt) return 'REVOKED';
  if (credential.expiresAt && new Date(credential.expiresAt).getTime() <= Date.now()) {
    return 'EXPIRED';
  }
  return 'ACTIVE';
}

function serializeCredential(credential, projectsById = new Map()) {
  const allowedIds = parseAllowedProjectIds(credential);
  const allowedProjects = Array.isArray(allowedIds)
    ? allowedIds.map((pid) => {
        const p = projectsById.get(Number(pid));
        return p
          ? { id: p.id, projectKey: p.projectKey, name: p.name }
          : { id: Number(pid), projectKey: `#${pid}`, name: `Project #${pid}` };
      })
    : null;

  return {
    id: credential.id,
    name: credential.name,
    clientType: credential.clientType,
    tokenPrefix: credential.tokenPrefix,
    scopes: parseScopes(credential),
    allowedProjectIds: allowedIds,
    allowedProjects,
    status: getCredentialStatus(credential),
    expiresAt: credential.expiresAt || null,
    revokedAt: credential.revokedAt || null,
    lastUsedAt: credential.lastUsedAt || null,
    lastUsedIp: credential.lastUsedIp || '',
    createdAt: credential.createdAt,
    updatedAt: credential.updatedAt,
    user: credential.user
      ? {
          id: credential.user.id,
          name: credential.user.name,
          email: credential.user.email,
          role: credential.user.role,
          additionalRole: credential.user.additionalRole || null,
          isActive: Boolean(credential.user.isActive),
        }
      : { id: credential.userId },
    createdBy: credential.createdBy
      ? {
          id: credential.createdBy.id,
          name: credential.createdBy.name,
          email: credential.createdBy.email,
        }
      : null,
  };
}

function serializeAuditLog(log) {
  return {
    id: log.id,
    credentialId: log.credentialId,
    toolName: log.toolName,
    actionType: log.actionType,
    targetRef: log.targetRef || '',
    status: log.status,
    errorMessage: log.errorMessage || null,
    durationMs: log.durationMs || 0,
    createdAt: log.createdAt,
    user: log.user ? { id: log.user.id, name: log.user.name, email: log.user.email } : null,
    project: log.project
      ? { id: log.project.id, projectKey: log.project.projectKey, name: log.project.name }
      : null,
  };
}

async function listMcpCredentials(req, res, next) {
  try {
    const [credentials, projects, users, recentAuditLogs] = await Promise.all([
      McpCredential.findAll({
        include: [
          {
            model: User,
            as: 'user',
            attributes: ['id', 'name', 'email', 'role', 'additionalRole', 'isActive'],
          },
          {
            model: User,
            as: 'createdBy',
            attributes: ['id', 'name', 'email'],
          },
        ],
        order: [['id', 'DESC']],
      }),
      Project.findAll({
        attributes: ['id', 'projectKey', 'name', 'status'],
        order: [['id', 'ASC']],
      }),
      User.findAll({
        where: { isActive: true },
        attributes: ['id', 'name', 'email', 'role', 'additionalRole'],
        order: [['name', 'ASC']],
      }),
      McpAuditLog.findAll({
        include: [
          { model: User, as: 'user', attributes: ['id', 'name', 'email'] },
          { model: Project, as: 'project', attributes: ['id', 'projectKey', 'name'] },
        ],
        order: [['id', 'DESC']],
        limit: 20,
      }),
    ]);

    const projectsById = new Map(projects.map((p) => [Number(p.id), p]));

    return res.json({
      mcpEndpointUrl: resolvePublicMcpEndpointUrl(req),
      dashboardUrl: String(process.env.APP_PUBLIC_URL || 'https://dashboard.tolii.in').replace(/\/+$/, ''),
      credentials: credentials.map((c) => serializeCredential(c, projectsById)),
      projects: projects.map((p) => ({
        id: p.id,
        projectKey: p.projectKey,
        name: p.name,
        status: p.status,
      })),
      members: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        additionalRole: u.additionalRole || null,
      })),
      recentAuditLogs: recentAuditLogs.map(serializeAuditLog),
    });
  } catch (err) {
    const code = err?.parent?.code || err?.original?.code;
    if (code === 'ER_NO_SUCH_TABLE') {
      return res.status(503).json({
        message: 'MCP database tables are not initialized yet. Apply 202612210001-create-mcp-tables.js.',
      });
    }
    return next(err);
  }
}

async function createMcpCredential(req, res, next) {
  try {
    const userId = Number(req.body?.userId);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ message: 'Please select a valid active team member.' });
    }

    const name = String(req.body?.name || '').trim();
    if (!name || name.length > 120) {
      return res.status(400).json({ message: 'Credential label (1-120 characters) is required.' });
    }

    const clientType = String(req.body?.clientType || 'antigravity').trim().toLowerCase();
    if (!ALLOWED_CLIENT_TYPES.has(clientType)) {
      return res.status(400).json({ message: 'Invalid client type.' });
    }

    const rawScopes = Array.isArray(req.body?.scopes) ? req.body.scopes : ['read', 'write'];
    const scopes = Array.from(
      new Set(
        rawScopes
          .map((s) => String(s || '').trim().toLowerCase())
          .filter((s) => ALLOWED_SCOPES.has(s))
      )
    );
    if (scopes.length === 0) {
      return res.status(400).json({ message: 'At least one scope (read, write, delete) is required.' });
    }
    if (!scopes.includes('read')) {
      scopes.unshift('read');
    }

    const projectIdentifiers = Array.isArray(req.body?.projectIdentifiers)
      ? req.body.projectIdentifiers.filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
      : [];

    let expiresDays = 90;
    if (req.body?.expiresDays === null || req.body?.expiresDays === '' || req.body?.expiresDays === 0) {
      expiresDays = null;
    } else if (req.body?.expiresDays !== undefined) {
      const parsedDays = Number(req.body.expiresDays);
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
        return res.status(400).json({ message: 'Expiry days must be between 1 and 3650, or null for never.' });
      }
      expiresDays = parsedDays;
    }

    const { credential, rawToken } = await createCredentialRecord({
      userId,
      name,
      clientType,
      scopes,
      allowedProjectIdentifiers: projectIdentifiers,
      expiresDays,
      createdById: req.user.id,
    });

    const reloaded = await McpCredential.findByPk(credential.id, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'role', 'additionalRole', 'isActive'] },
        { model: User, as: 'createdBy', attributes: ['id', 'name', 'email'] },
      ],
    });
    const projects = await Project.findAll({ attributes: ['id', 'projectKey', 'name'] });
    const projectsById = new Map(projects.map((p) => [Number(p.id), p]));

    await McpAuditLog.create({
      credentialId: credential.id,
      userId: req.user.id,
      projectId: null,
      toolName: 'credential:create',
      actionType: 'auth',
      targetRef: `${credential.tokenPrefix} (${reloaded?.user?.email || userId})`.slice(0, 64),
      status: 'success',
      durationMs: 0,
    }).catch(() => {});

    return res.status(201).json({
      credential: serializeCredential(reloaded, projectsById),
      rawToken,
      mcpEndpointUrl: resolvePublicMcpEndpointUrl(req),
      dashboardUrl: String(process.env.APP_PUBLIC_URL || 'https://dashboard.tolii.in').replace(/\/+$/, ''),
    });
  } catch (err) {
    if (err?.message?.includes('not found') || err?.message?.includes('inactive')) {
      return res.status(400).json({ message: err.message });
    }
    return next(err);
  }
}

async function rotateMcpCredential(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid credential ID.' });
    }

    const credential = await McpCredential.findByPk(id, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'role', 'additionalRole', 'isActive'] },
        { model: User, as: 'createdBy', attributes: ['id', 'name', 'email'] },
      ],
    });
    if (!credential) {
      return res.status(404).json({ message: 'MCP credential not found.' });
    }
    if (credential.revokedAt) {
      return res.status(409).json({ message: 'Revoked credentials cannot be rotated. Create a new credential instead.' });
    }
    if (!credential.user || !credential.user.isActive) {
      return res.status(409).json({ message: 'Cannot rotate credential for an inactive user.' });
    }

    const { rawToken, tokenPrefix, tokenHash } = generateRawMcpToken();
    await credential.update({ tokenPrefix, tokenHash });
    await credential.reload();

    const projects = await Project.findAll({ attributes: ['id', 'projectKey', 'name'] });
    const projectsById = new Map(projects.map((p) => [Number(p.id), p]));

    await McpAuditLog.create({
      credentialId: credential.id,
      userId: req.user.id,
      projectId: null,
      toolName: 'credential:rotate',
      actionType: 'auth',
      targetRef: `${credential.tokenPrefix} (${credential.user?.email || credential.userId})`.slice(0, 64),
      status: 'success',
      durationMs: 0,
    }).catch(() => {});

    return res.json({
      credential: serializeCredential(credential, projectsById),
      rawToken,
      mcpEndpointUrl: resolvePublicMcpEndpointUrl(req),
      dashboardUrl: String(process.env.APP_PUBLIC_URL || 'https://dashboard.tolii.in').replace(/\/+$/, ''),
    });
  } catch (err) {
    return next(err);
  }
}

async function revokeMcpCredential(req, res, next) {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Invalid credential ID.' });
    }

    const credential = await McpCredential.findByPk(id, {
      include: [
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'role', 'additionalRole', 'isActive'] },
        { model: User, as: 'createdBy', attributes: ['id', 'name', 'email'] },
      ],
    });
    if (!credential) {
      return res.status(404).json({ message: 'MCP credential not found.' });
    }
    if (credential.revokedAt) {
      return res.status(409).json({ message: 'MCP credential is already revoked.' });
    }

    await credential.update({ revokedAt: new Date() });
    await credential.reload();

    const projects = await Project.findAll({ attributes: ['id', 'projectKey', 'name'] });
    const projectsById = new Map(projects.map((p) => [Number(p.id), p]));

    await McpAuditLog.create({
      credentialId: credential.id,
      userId: req.user.id,
      projectId: null,
      toolName: 'credential:revoke',
      actionType: 'auth',
      targetRef: `${credential.tokenPrefix} (${credential.user?.email || credential.userId})`.slice(0, 64),
      status: 'success',
      durationMs: 0,
    }).catch(() => {});

    return res.json({
      credential: serializeCredential(credential, projectsById),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listMcpCredentials,
  createMcpCredential,
  rotateMcpCredential,
  revokeMcpCredential,
};
