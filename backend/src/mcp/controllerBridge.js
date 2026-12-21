const {
  Project,
  McpAuditLog,
  McpIdempotencyKey,
  User,
  ProjectMember,
} = require('../models/sql');
const { Op } = require('sequelize');
const {
  assertMcpScope,
  assertProjectAllowedByCredential,
  isProjectAllowedByCredential,
} = require('../middleware/mcpAuth');
const {
  getAuthorizedProjectIdsForUser,
  resolveProjectRecord,
} = require('../middleware/projectContext');
const { isGlobalAdmin } = require('../utils/rolePermissions');

function getAppPublicUrl() {
  return String(process.env.APP_PUBLIC_URL || 'https://dashboard.tolii.in').replace(/\/+$/, '');
}

function buildTicketDashboardUrl(ticketId) {
  return `${getAppPublicUrl()}/tickets/${encodeURIComponent(String(ticketId))}`;
}

/**
 * Invokes an existing Express middleware + controller chain in-process, preserving
 * 100% of existing RBAC, Archived 409, cross-project checks, TicketCounter, Activity,
 * Notifications, and WhatsApp automation without duplicating controller logic.
 */
async function runControllerChain(handlers, reqInit = {}) {
  const headers = {};
  if (reqInit.headers && typeof reqInit.headers === 'object') {
    for (const [k, v] of Object.entries(reqInit.headers)) {
      headers[String(k).toLowerCase()] = v;
    }
  }

  const req = {
    method: reqInit.method || 'GET',
    originalUrl: reqInit.originalUrl || '/mcp-bridge',
    url: reqInit.originalUrl || '/mcp-bridge',
    path: reqInit.path || '/mcp-bridge',
    params: { ...(reqInit.params || {}) },
    query: { ...(reqInit.query || {}) },
    body: reqInit.body !== undefined ? reqInit.body : {},
    files: reqInit.files || [],
    user: reqInit.user,
    ip: reqInit.ip || '127.0.0.1',
    headers,
    project: reqInit.project || null,
    projectMembership: reqInit.projectMembership || null,
    projectCapabilities: reqInit.projectCapabilities || null,
    get(name) {
      return headers[String(name || '').toLowerCase()] || '';
    },
    header(name) {
      return headers[String(name || '').toLowerCase()] || '';
    },
  };

  let capturedStatus = 200;
  let capturedBody = null;
  let responseSent = false;
  const responseHeaders = {};

  const res = {
    statusCode: 200,
    status(code) {
      capturedStatus = Number(code) || 200;
      res.statusCode = capturedStatus;
      return res;
    },
    set(key, val) {
      responseHeaders[String(key).toLowerCase()] = val;
      return res;
    },
    header(key, val) {
      responseHeaders[String(key).toLowerCase()] = val;
      return res;
    },
    json(payload) {
      capturedBody = payload;
      responseSent = true;
      return res;
    },
    send(payload) {
      capturedBody = payload;
      responseSent = true;
      return res;
    },
    end(payload) {
      if (payload !== undefined) capturedBody = payload;
      responseSent = true;
      return res;
    },
  };

  for (const fn of handlers) {
    if (responseSent) break;
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        if (err) return reject(err);
        return resolve();
      };

      // Wrap res.json/send/end so returning directly resolves the step promise
      const origJson = res.json;
      const origSend = res.send;
      const origEnd = res.end;

      res.json = (payload) => {
        origJson(payload);
        done();
        return res;
      };
      res.send = (payload) => {
        origSend(payload);
        done();
        return res;
      };
      res.end = (payload) => {
        origEnd(payload);
        done();
        return res;
      };

      Promise.resolve()
        .then(() => fn(req, res, done))
        .then(
          () => {
            // Wait for explicit next() or res.json() when async work is pending
          },
          (err) => done(err)
        );
    });
  }

  if (capturedStatus >= 400) {
    const err = new Error(capturedBody?.message || `Operation failed with HTTP ${capturedStatus}`);
    err.statusCode = capturedStatus;
    err.details = capturedBody;
    throw err;
  }

  return {
    statusCode: capturedStatus,
    body: capturedBody,
    req,
  };
}

/**
 * Resolves a project identifier (ID or key) or picks the default only when unambiguous,
 * enforcing credential-level allowedProjectIds before controller membership checks run.
 */
async function resolveProjectForMcp(mcpContext, projectIdent) {
  const cleaned =
    projectIdent !== undefined && projectIdent !== null ? String(projectIdent).trim() : '';
  if (cleaned) {
    const project = await resolveProjectRecord(cleaned);
    if (!project) {
      const err = new Error(`Project '${cleaned}' not found.`);
      err.statusCode = 404;
      throw err;
    }
    assertProjectAllowedByCredential(mcpContext, project.id);
    return project;
  }

  // No explicit project provided: auto-resolve only if exactly 1 accessible project exists
  let accessibleProjects = [];
  if (isGlobalAdmin(mcpContext.user)) {
    accessibleProjects = await Project.findAll({ order: [['id', 'ASC']] });
  } else {
    const authIds = await getAuthorizedProjectIdsForUser(mcpContext.user);
    if (authIds.length > 0) {
      accessibleProjects = await Project.findAll({
        where: { id: authIds },
        order: [['id', 'ASC']],
      });
    }
  }

  accessibleProjects = accessibleProjects.filter((p) =>
    isProjectAllowedByCredential(mcpContext, p.id)
  );

  if (accessibleProjects.length === 1) {
    return accessibleProjects[0];
  }

  const availableKeys = accessibleProjects.map((p) => p.projectKey).join(', ');
  const err = new Error(
    accessibleProjects.length === 0
      ? 'No authorized projects available for this credential.'
      : `Multiple projects accessible (${availableKeys}). Specify 'project' (key or ID).`
  );
  err.statusCode = accessibleProjects.length === 0 ? 403 : 400;
  throw err;
}

/**
 * Resolves assignee inputs (numeric userId, email, or name) within authorized project users.
 */
async function resolveProjectUserIdentifiers(projectId, inputs = []) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return [];
  }

  const [memberships, globalAdmins] = await Promise.all([
    ProjectMember.findAll({
      where: { projectId },
      include: [
        {
          model: User,
          as: 'user',
          where: { isActive: true },
          attributes: ['id', 'name', 'email', 'role'],
        },
      ],
    }),
    User.findAll({
      where: {
        isActive: true,
        [Op.or]: [{ role: 'Administrator' }, { additionalRole: 'Administrator' }],
      },
      attributes: ['id', 'name', 'email', 'role'],
    }),
  ]);

  const byId = new Map();
  memberships.forEach((m) => {
    if (m.user) byId.set(Number(m.user.id), m.user);
  });
  globalAdmins.forEach((u) => {
    byId.set(Number(u.id), u);
  });
  const authorizedUsers = Array.from(byId.values());

  const resolvedIds = [];
  for (const rawItem of inputs) {
    if (rawItem === undefined || rawItem === null || rawItem === '') continue;

    if (typeof rawItem === 'number' || /^\d+$/.test(String(rawItem).trim())) {
      const uid = Number(rawItem);
      const found = byId.get(uid);
      if (!found) {
        const err = new Error(`User ID ${uid} is not an active member of this project.`);
        err.statusCode = 400;
        throw err;
      }
      resolvedIds.push(uid);
      continue;
    }

    const needle = String(rawItem).trim().toLowerCase();
    const exactEmail = authorizedUsers.find((u) => String(u.email || '').toLowerCase() === needle);
    if (exactEmail) {
      resolvedIds.push(exactEmail.id);
      continue;
    }

    const exactName = authorizedUsers.filter((u) => String(u.name || '').toLowerCase() === needle);
    if (exactName.length === 1) {
      resolvedIds.push(exactName[0].id);
      continue;
    }
    if (exactName.length > 1) {
      const err = new Error(
        `Assignee name '${rawItem}' matches multiple project members (${exactName
          .map((u) => `${u.name} <${u.email}>`)
          .join(', ')}). Use email or userId.`
      );
      err.statusCode = 400;
      throw err;
    }

    const partialMatches = authorizedUsers.filter((u) =>
      String(u.name || '').toLowerCase().includes(needle)
    );
    if (partialMatches.length === 1) {
      resolvedIds.push(partialMatches[0].id);
      continue;
    }
    if (partialMatches.length > 1) {
      const err = new Error(
        `Assignee '${rawItem}' is ambiguous (${partialMatches
          .map((u) => `${u.name} <${u.email}>`)
          .join(', ')}). Provide exact name, email, or userId.`
      );
      err.statusCode = 400;
      throw err;
    }

    const err = new Error(`Member '${rawItem}' not found in this project.`);
    err.statusCode = 400;
    throw err;
  }

  return Array.from(new Set(resolvedIds));
}

function compactTicket(ticket, { includeFullDescription = false, includeComments = false } = {}) {
  if (!ticket) return null;
  const result = {
    id: ticket.id,
    ticketId: ticket.ticketId,
    projectId: ticket.projectId,
    title: ticket.title,
    type: ticket.type,
    status: ticket.status,
    priority: ticket.priority,
    module: ticket.module,
    deadline: ticket.deadline || null,
    isDraft: Boolean(ticket.isDraft),
    reporter: ticket.reporter
      ? { id: ticket.reporter.id, name: ticket.reporter.name, email: ticket.reporter.email }
      : null,
    assignees: Array.isArray(ticket.assignees)
      ? ticket.assignees.map((u) => ({ id: u.id, name: u.name, email: u.email }))
      : [],
    parentId: ticket.parentId || null,
    parentTicketId: ticket.parent?.ticketId || null,
    replyCount: ticket.replyCount || 0,
    attachmentCount: Array.isArray(ticket.attachments) ? ticket.attachments.length : 0,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
    dashboardUrl: buildTicketDashboardUrl(ticket.ticketId),
  };

  if (includeFullDescription) {
    result.description = ticket.description;
    if (ticket.expectedBehaviour) result.expectedBehaviour = ticket.expectedBehaviour;
    if (ticket.actualBehaviour) result.actualBehaviour = ticket.actualBehaviour;
    if (ticket.stepsToReproduce) result.stepsToReproduce = ticket.stepsToReproduce;
    if (ticket.device) result.device = ticket.device;
    if (ticket.operatingSystem) result.operatingSystem = ticket.operatingSystem;
    if (ticket.appVersion) result.appVersion = ticket.appVersion;
    if (Array.isArray(ticket.children)) {
      result.children = ticket.children.map((c) => ({
        id: c.id,
        ticketId: c.ticketId,
        title: c.title,
        type: c.type,
        status: c.status,
        priority: c.priority,
      }));
    }
    if (Array.isArray(ticket.links)) {
      result.links = ticket.links.map((l) => ({
        id: l.id,
        linkType: l.linkType,
        direction: l.direction,
        ticket: l.ticket
          ? {
              id: l.ticket.id,
              ticketId: l.ticket.ticketId,
              title: l.ticket.title,
              status: l.ticket.status,
            }
          : null,
      }));
    }
  }

  if (includeComments && Array.isArray(ticket.comments)) {
    result.comments = ticket.comments.map((c) => ({
      id: c.id,
      text: c.text,
      time: c.time,
      createdAt: c.createdAt,
      author: c.author
        ? { id: c.author.id, name: c.author.name, email: c.author.email }
        : null,
    }));
  }

  return result;
}

async function writeAuditLog({
  mcpContext,
  toolName,
  actionType,
  projectId = null,
  targetRef = '',
  status = 'success',
  errorMessage = null,
  durationMs = 0,
}) {
  try {
    await McpAuditLog.create({
      credentialId: mcpContext?.credentialId || null,
      userId: mcpContext?.user?.id || null,
      projectId: projectId ? Number(projectId) : null,
      toolName: String(toolName || 'unknown').slice(0, 64),
      actionType,
      targetRef: String(targetRef || '').slice(0, 64),
      status,
      errorMessage: errorMessage ? String(errorMessage).slice(0, 2000) : null,
      durationMs: Math.max(0, Math.round(durationMs)),
    });
  } catch {
    // Non-blocking audit logging
  }
}

/**
 * Wraps every MCP tool call with scope enforcement, optional retry idempotency,
 * audit logging, and safe error serialization.
 */
async function executeMcpTool(
  {
    mcpContext,
    toolName,
    scope = 'read',
    actionType = 'read',
    idempotencyKey = '',
  },
  fn
) {
  const startedAt = Date.now();
  const auditMeta = { projectId: null, targetRef: '' };

  try {
    assertMcpScope(mcpContext, scope);

    const cleanKey = idempotencyKey ? String(idempotencyKey).trim().slice(0, 128) : '';
    if (cleanKey && scope !== 'read' && mcpContext?.credentialId) {
      const existing = await McpIdempotencyKey.findOne({
        where: {
          credentialId: mcpContext.credentialId,
          toolName,
          idempotencyKey: cleanKey,
        },
      });
      if (existing) {
        const cachedPayload = JSON.parse(existing.responseJson);
        await writeAuditLog({
          mcpContext,
          toolName,
          actionType,
          projectId: cachedPayload.projectId || null,
          targetRef: cachedPayload.ticketId || cleanKey,
          status: 'success',
          durationMs: Date.now() - startedAt,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ...cachedPayload, idempotentReplay: true }),
            },
          ],
        };
      }
    }

    const payload = await fn(auditMeta);

    if (cleanKey && scope !== 'read' && mcpContext?.credentialId) {
      try {
        await McpIdempotencyKey.create({
          credentialId: mcpContext.credentialId,
          toolName,
          idempotencyKey: cleanKey,
          responseJson: JSON.stringify(payload),
        });
      } catch (dupErr) {
        if (dupErr?.name !== 'SequelizeUniqueConstraintError') {
          throw dupErr;
        }
      }
    }

    await writeAuditLog({
      mcpContext,
      toolName,
      actionType,
      projectId: auditMeta.projectId,
      targetRef: auditMeta.targetRef,
      status: 'success',
      durationMs: Date.now() - startedAt,
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(payload),
        },
      ],
    };
  } catch (err) {
    const statusCode = Number(err?.statusCode) || 500;
    const isDenied = statusCode === 403 || statusCode === 401;
    await writeAuditLog({
      mcpContext,
      toolName,
      actionType,
      projectId: auditMeta.projectId,
      targetRef: auditMeta.targetRef,
      status: isDenied ? 'denied' : 'error',
      errorMessage: err?.message || 'Unexpected error',
      durationMs: Date.now() - startedAt,
    });

    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error: true,
            statusCode,
            message: err?.message || 'Operation failed.',
          }),
        },
      ],
    };
  }
}

module.exports = {
  getAppPublicUrl,
  buildTicketDashboardUrl,
  runControllerChain,
  resolveProjectForMcp,
  resolveProjectUserIdentifiers,
  compactTicket,
  executeMcpTool,
};
