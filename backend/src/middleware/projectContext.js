const { Project, ProjectMember } = require('../models/sql');
const {
  isGlobalAdmin,
  getEffectiveProjectCapabilities,
  hasProjectRole,
} = require('../utils/rolePermissions');

function extractProjectIdentifier(req, source = 'param') {
  if (source === 'param') {
    return req.params.projectId ?? req.params.id ?? null;
  }
  return (
    req.headers['x-project-id'] ??
    req.query.projectId ??
    req.body?.projectId ??
    req.params.projectId ??
    null
  );
}

async function resolveProjectRecord(identifier) {
  if (identifier === null || identifier === undefined) return null;
  const raw = String(identifier).trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const numId = Number(raw);
    if (!Number.isInteger(numId) || numId <= 0) return null;
    return Project.findByPk(numId);
  }

  const normalizedKey = raw.toUpperCase();
  if (!/^[A-Z0-9]{2,16}$/.test(normalizedKey)) {
    return null;
  }
  return Project.findOne({ where: { projectKey: normalizedKey } });
}

function requireProjectAccess(options = {}) {
  const { source = 'param', requireActive = false } = options;

  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Authentication required. Please sign in.' });
      }

      const identifier = extractProjectIdentifier(req, source);
      if (identifier === null || identifier === undefined || String(identifier).trim() === '') {
        return res.status(400).json({ message: 'Project context is required.' });
      }

      const project = await resolveProjectRecord(identifier);
      if (!project) {
        return res.status(404).json({ message: 'Project not found.' });
      }

      const membership = await ProjectMember.findOne({
        where: { projectId: project.id, userId: req.user.id },
      });

      if (!isGlobalAdmin(req.user) && !membership) {
        return res.status(403).json({ message: 'You do not have access to this project.' });
      }

      if (requireActive && project.status === 'Archived') {
        return res.status(409).json({
          message: 'Archived projects are read-only and cannot accept new memberships or work.',
        });
      }

      req.project = project;
      req.projectMembership = membership || null;
      req.projectCapabilities = getEffectiveProjectCapabilities(req.user, membership);
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

function requireProjectRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required. Please sign in.' });
    }
    if (!req.project) {
      return res.status(400).json({ message: 'Project context is required.' });
    }
    if (!hasProjectRole(req.user, req.projectMembership, ...roles)) {
      return res.status(403).json({
        message: `Project access restricted. Required project role: ${roles.join(' or ')}.`,
      });
    }
    return next();
  };
}

function requireActiveProject(req, res, next) {
  if (!req.project) {
    return res.status(400).json({ message: 'Project context is required.' });
  }
  if (req.project.status === 'Archived') {
    return res.status(409).json({
      message: 'Archived projects are read-only and cannot accept new memberships or work.',
    });
  }
  return next();
}

async function resolveOptionalProjectContext(req, options = {}) {
  const { requireActive = false } = options;
  const identifier = extractProjectIdentifier(req, 'context');
  if (identifier === null || identifier === undefined || String(identifier).trim() === '') {
    return { provided: false, project: null, membership: null, capabilities: null };
  }

  const project = await resolveProjectRecord(identifier);
  if (!project) {
    const err = new Error('Project not found.');
    err.statusCode = 404;
    throw err;
  }

  const membership = await ProjectMember.findOne({
    where: { projectId: project.id, userId: req.user.id },
  });
  if (!isGlobalAdmin(req.user) && !membership) {
    const err = new Error('You do not have access to this project.');
    err.statusCode = 403;
    throw err;
  }

  if (requireActive && project.status === 'Archived') {
    const err = new Error(
      'Archived projects are read-only and cannot accept new memberships or work.'
    );
    err.statusCode = 409;
    throw err;
  }

  return {
    provided: true,
    project,
    membership: membership || null,
    capabilities: getEffectiveProjectCapabilities(req.user, membership),
  };
}

async function getAuthorizedProjectIdsForUser(user) {
  if (!user) return [];
  if (isGlobalAdmin(user)) {
    const all = await Project.findAll({ attributes: ['id'] });
    return all.map((p) => p.id);
  }
  const memberships = await ProjectMember.findAll({
    where: { userId: user.id },
    attributes: ['projectId'],
  });
  return memberships.map((m) => m.projectId);
}

async function authorizeProjectForRecord(req, recordProjectId, options = {}) {
  const { requireActive = false } = options;
  if (!req.user) {
    const err = new Error('Authentication required. Please sign in.');
    err.statusCode = 401;
    throw err;
  }

  const targetProjectId = Number(recordProjectId);
  if (!Number.isInteger(targetProjectId) || targetProjectId <= 0) {
    const err = new Error('Project not found.');
    err.statusCode = 404;
    throw err;
  }

  const suppliedIdentifier = extractProjectIdentifier(req, 'context');
  if (
    suppliedIdentifier !== null &&
    suppliedIdentifier !== undefined &&
    String(suppliedIdentifier).trim() !== ''
  ) {
    const suppliedProject = await resolveProjectRecord(suppliedIdentifier);
    if (!suppliedProject) {
      const err = new Error('Project not found.');
      err.statusCode = 404;
      throw err;
    }
    if (suppliedProject.id !== targetProjectId) {
      const err = new Error('Record does not belong to the specified project.');
      err.statusCode = 403;
      throw err;
    }
  }

  const project = await Project.findByPk(targetProjectId);
  if (!project) {
    const err = new Error('Project not found.');
    err.statusCode = 404;
    throw err;
  }

  const membership = await ProjectMember.findOne({
    where: { projectId: project.id, userId: req.user.id },
  });

  if (!isGlobalAdmin(req.user) && !membership) {
    const err = new Error('You do not have access to this project.');
    err.statusCode = 403;
    throw err;
  }

  if (requireActive && project.status === 'Archived') {
    const err = new Error(
      'Archived projects are read-only and cannot accept new memberships or work.'
    );
    err.statusCode = 409;
    throw err;
  }

  const capabilities = getEffectiveProjectCapabilities(req.user, membership);
  req.project = project;
  req.projectMembership = membership || null;
  req.projectCapabilities = capabilities;
  return { project, membership: membership || null, capabilities };
}

module.exports = {
  resolveProjectRecord,
  requireProjectAccess,
  requireProjectRole,
  requireActiveProject,
  resolveOptionalProjectContext,
  getAuthorizedProjectIdsForUser,
  authorizeProjectForRecord,
};
