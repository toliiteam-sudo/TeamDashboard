const {
  sequelize,
  Project,
  ProjectMember,
  TicketCounter,
  User,
} = require('../models/sql');
const { serializeUser } = require('../utils/sqlSerializers');
const {
  PROJECT_ROLES,
  isGlobalAdmin,
  getEffectiveProjectCapabilities,
} = require('../utils/rolePermissions');

const ALLOWED_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const DEFAULT_MODULES = [
  'Authentication',
  'Booking',
  'Payments',
  'Activities',
  'Community',
  'Cafe',
  'Profile',
  'Notifications',
];

function serializeProject(project, membership, user, extra = {}) {
  return {
    _id: String(project.id),
    id: project.id,
    projectKey: project.projectKey,
    name: project.name,
    description: project.description || '',
    status: project.status,
    defaultPriority: project.defaultPriority,
    modules: project.modules,
    createdById: project.createdById || null,
    archivedAt: project.archivedAt || null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
    myProjectRole: membership?.projectRole || null,
    capabilities: getEffectiveProjectCapabilities(user, membership),
    ...extra,
  };
}

function serializeProjectMember(membership) {
  return {
    _id: String(membership.id),
    id: membership.id,
    projectId: membership.projectId,
    userId: membership.userId,
    projectRole: membership.projectRole,
    addedById: membership.addedById || null,
    createdAt: membership.createdAt,
    updatedAt: membership.updatedAt,
    user: membership.user ? serializeUser(membership.user) : null,
  };
}

function normalizeAndValidateModules(modulesInput) {
  if (modulesInput === undefined) {
    return { value: [...DEFAULT_MODULES] };
  }
  if (!Array.isArray(modulesInput)) {
    return { error: 'modules must be a non-empty array of module names.' };
  }
  const clean = [
    ...new Set(modulesInput.map((m) => String(m || '').trim()).filter(Boolean)),
  ];
  if (clean.length === 0) {
    return { error: 'modules must contain at least one module.' };
  }
  if (clean.some((m) => m.length > 100)) {
    return { error: 'Each module name must be 100 characters or fewer.' };
  }
  return { value: clean };
}

async function listProjects(req, res, next) {
  try {
    const statusFilter = req.query.status ? String(req.query.status).trim() : '';
    const where = {};
    if (statusFilter) {
      if (!['Active', 'Archived'].includes(statusFilter)) {
        return res.status(422).json({ message: 'Invalid status filter. Use Active or Archived.' });
      }
      where.status = statusFilter;
    }

    const globalAdmin = isGlobalAdmin(req.user);
    const memberships = await ProjectMember.findAll({
      where: { userId: req.user.id },
    });
    const membershipByProjectId = new Map(memberships.map((m) => [m.projectId, m]));

    let projects;
    if (globalAdmin) {
      projects = await Project.findAll({
        where,
        order: [['id', 'ASC']],
      });
    } else {
      const projectIds = memberships.map((m) => m.projectId);
      if (projectIds.length === 0) {
        return res.json({ projects: [] });
      }
      projects = await Project.findAll({
        where: { ...where, id: projectIds },
        order: [['id', 'ASC']],
      });
    }

    return res.json({
      projects: projects.map((p) =>
        serializeProject(p, membershipByProjectId.get(p.id) || null, req.user)
      ),
    });
  } catch (err) {
    return next(err);
  }
}

async function createProject(req, res, next) {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name || name.length > 120) {
      return res.status(422).json({ message: 'Project name is required (max 120 characters).' });
    }

    const projectKey = String(req.body?.projectKey || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{2,16}$/.test(projectKey)) {
      return res.status(422).json({
        message: 'Project key must be 2 to 16 uppercase alphanumeric characters (A-Z, 0-9).',
      });
    }

    const existing = await Project.findOne({ where: { projectKey } });
    if (existing) {
      return res.status(409).json({ message: `Project key '${projectKey}' already exists.` });
    }

    const rawPriority = req.body?.defaultPriority
      ? String(req.body.defaultPriority).trim().toUpperCase()
      : 'MEDIUM';
    if (!ALLOWED_PRIORITIES.includes(rawPriority)) {
      return res.status(422).json({
        message: `defaultPriority must be one of: ${ALLOWED_PRIORITIES.join(', ')}.`,
      });
    }

    const modulesResult = normalizeAndValidateModules(req.body?.modules);
    if (modulesResult.error) {
      return res.status(422).json({ message: modulesResult.error });
    }

    const description =
      req.body?.description !== undefined && req.body?.description !== null
        ? String(req.body.description).trim()
        : '';

    const { project, membership } = await sequelize.transaction(async (transaction) => {
      const created = await Project.create(
        {
          projectKey,
          name,
          description,
          status: 'Active',
          defaultPriority: rawPriority,
          modules: modulesResult.value,
          createdById: req.user.id,
        },
        { transaction }
      );

      await TicketCounter.create(
        {
          counterKey: `project:${created.id}:tickets`,
          lastSequence: 0,
        },
        { transaction }
      );

      const creatorMembership = await ProjectMember.create(
        {
          projectId: created.id,
          userId: req.user.id,
          projectRole: 'Project Admin',
          addedById: req.user.id,
        },
        { transaction }
      );

      return { project: created, membership: creatorMembership };
    });

    return res.status(201).json({
      project: serializeProject(project, membership, req.user),
    });
  } catch (err) {
    return next(err);
  }
}

async function getProjectById(req, res, next) {
  try {
    const memberCount = await ProjectMember.count({
      where: { projectId: req.project.id },
    });
    return res.json({
      project: serializeProject(req.project, req.projectMembership, req.user, { memberCount }),
    });
  } catch (err) {
    return next(err);
  }
}

async function updateProject(req, res, next) {
  try {
    if (
      req.body?.projectKey !== undefined &&
      String(req.body.projectKey).trim().toUpperCase() !== req.project.projectKey
    ) {
      return res.status(422).json({ message: 'Project key cannot be changed once created.' });
    }

    const updates = {};

    if (req.body?.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name || name.length > 120) {
        return res.status(422).json({ message: 'Project name must be 1 to 120 characters.' });
      }
      updates.name = name;
    }

    if (req.body?.description !== undefined) {
      updates.description =
        req.body.description === null ? '' : String(req.body.description).trim();
    }

    if (req.body?.defaultPriority !== undefined) {
      const prio = String(req.body.defaultPriority || '').trim().toUpperCase();
      if (!ALLOWED_PRIORITIES.includes(prio)) {
        return res.status(422).json({
          message: `defaultPriority must be one of: ${ALLOWED_PRIORITIES.join(', ')}.`,
        });
      }
      updates.defaultPriority = prio;
    }

    if (req.body?.modules !== undefined) {
      const modulesResult = normalizeAndValidateModules(req.body.modules);
      if (modulesResult.error) {
        return res.status(422).json({ message: modulesResult.error });
      }
      req.project.modules = modulesResult.value;
      updates.modulesJson = req.project.modulesJson;
    }

    await req.project.update(updates);
    await req.project.reload();

    return res.json({
      project: serializeProject(req.project, req.projectMembership, req.user),
    });
  } catch (err) {
    return next(err);
  }
}

async function archiveProject(req, res, next) {
  try {
    const updated = await sequelize.transaction(async (transaction) => {
      const project = await Project.findByPk(req.project.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!project) {
        const err = new Error('Project not found.');
        err.statusCode = 404;
        throw err;
      }
      if (project.status === 'Archived') {
        const err = new Error('Project is already archived.');
        err.statusCode = 409;
        throw err;
      }
      await project.update({ status: 'Archived', archivedAt: new Date() }, { transaction });
      return project;
    });
    return res.json({
      project: serializeProject(updated, req.projectMembership, req.user),
    });
  } catch (err) {
    return next(err);
  }
}

async function restoreProject(req, res, next) {
  try {
    const updated = await sequelize.transaction(async (transaction) => {
      const project = await Project.findByPk(req.project.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!project) {
        const err = new Error('Project not found.');
        err.statusCode = 404;
        throw err;
      }
      if (project.status === 'Active') {
        const err = new Error('Project is already active.');
        err.statusCode = 409;
        throw err;
      }
      await project.update({ status: 'Active', archivedAt: null }, { transaction });
      return project;
    });
    return res.json({
      project: serializeProject(updated, req.projectMembership, req.user),
    });
  } catch (err) {
    return next(err);
  }
}

async function listProjectMembers(req, res, next) {
  try {
    const members = await ProjectMember.findAll({
      where: { projectId: req.project.id },
      include: [{ model: User, as: 'user' }],
      order: [['id', 'ASC']],
    });
    return res.json({
      members: members.map(serializeProjectMember),
    });
  } catch (err) {
    return next(err);
  }
}

async function addProjectMember(req, res, next) {
  try {
    const targetUserId = Number(req.body?.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(422).json({ message: 'Valid userId is required.' });
    }

    const projectRole = req.body?.projectRole
      ? String(req.body.projectRole).trim()
      : 'Developer';
    if (!PROJECT_ROLES.includes(projectRole)) {
      return res.status(422).json({
        message: `projectRole must be one of: ${PROJECT_ROLES.join(', ')}.`,
      });
    }

    const targetUser = await User.findByPk(targetUserId);
    if (!targetUser || !targetUser.isActive) {
      return res.status(404).json({ message: 'Target user not found.' });
    }

    const full = await sequelize.transaction(async (transaction) => {
      const project = await Project.findByPk(req.project.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!project || project.status === 'Archived') {
        const err = new Error(
          'Archived projects are read-only and cannot accept new memberships or work.'
        );
        err.statusCode = 409;
        throw err;
      }

      const existing = await ProjectMember.findOne({
        where: { projectId: req.project.id, userId: targetUserId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (existing) {
        const err = new Error('User is already a member of this project.');
        err.statusCode = 409;
        throw err;
      }

      const created = await ProjectMember.create(
        {
          projectId: req.project.id,
          userId: targetUserId,
          projectRole,
          addedById: req.user.id,
        },
        { transaction }
      );
      return ProjectMember.findByPk(created.id, {
        include: [{ model: User, as: 'user' }],
        transaction,
      });
    });

    return res.status(201).json({ member: serializeProjectMember(full) });
  } catch (err) {
    return next(err);
  }
}

async function updateProjectMemberRole(req, res, next) {
  try {
    const targetUserId = Number(req.params.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(422).json({ message: 'Valid userId is required.' });
    }

    const projectRole = String(req.body?.projectRole || '').trim();
    if (!PROJECT_ROLES.includes(projectRole)) {
      return res.status(422).json({
        message: `projectRole must be one of: ${PROJECT_ROLES.join(', ')}.`,
      });
    }

    const replacementRaw = req.body?.replacementAdminUserId;
    const replacementAdminUserId =
      replacementRaw !== undefined && replacementRaw !== null && replacementRaw !== ''
        ? Number(replacementRaw)
        : null;

    const updatedMember = await sequelize.transaction(async (transaction) => {
      const project = await Project.findByPk(req.project.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!project || project.status === 'Archived') {
        const err = new Error(
          'Archived projects are read-only and cannot accept new memberships or work.'
        );
        err.statusCode = 409;
        throw err;
      }

      const members = await ProjectMember.findAll({
        where: { projectId: req.project.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const targetMembership = members.find((m) => m.userId === targetUserId);
      if (!targetMembership) {
        const err = new Error('Project membership not found.');
        err.statusCode = 404;
        throw err;
      }

      if (targetMembership.projectRole === 'Project Admin' && projectRole !== 'Project Admin') {
        const otherAdmins = members.filter(
          (m) => m.projectRole === 'Project Admin' && m.userId !== targetUserId
        );
        if (otherAdmins.length === 0) {
          if (!replacementAdminUserId || replacementAdminUserId === targetUserId) {
            const err = new Error(
              'Cannot demote the last Project Admin without assigning another Project Admin.'
            );
            err.statusCode = 409;
            throw err;
          }
          const replacement = members.find((m) => m.userId === replacementAdminUserId);
          if (!replacement) {
            const err = new Error(
              'replacementAdminUserId must be an existing member of this project.'
            );
            err.statusCode = 422;
            throw err;
          }
          await replacement.update({ projectRole: 'Project Admin' }, { transaction });
        }
      }

      await targetMembership.update({ projectRole }, { transaction });
      return ProjectMember.findByPk(targetMembership.id, {
        include: [{ model: User, as: 'user' }],
        transaction,
      });
    });

    return res.json({ member: serializeProjectMember(updatedMember) });
  } catch (err) {
    return next(err);
  }
}

async function removeProjectMember(req, res, next) {
  try {
    const targetUserId = Number(req.params.userId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(422).json({ message: 'Valid userId is required.' });
    }

    const replacementRaw = req.body?.replacementAdminUserId ?? req.query?.replacementAdminUserId;
    const replacementAdminUserId =
      replacementRaw !== undefined && replacementRaw !== null && replacementRaw !== ''
        ? Number(replacementRaw)
        : null;

    await sequelize.transaction(async (transaction) => {
      const project = await Project.findByPk(req.project.id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!project || project.status === 'Archived') {
        const err = new Error(
          'Archived projects are read-only and cannot accept new memberships or work.'
        );
        err.statusCode = 409;
        throw err;
      }

      const members = await ProjectMember.findAll({
        where: { projectId: req.project.id },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      const targetMembership = members.find((m) => m.userId === targetUserId);
      if (!targetMembership) {
        const err = new Error('Project membership not found.');
        err.statusCode = 404;
        throw err;
      }

      if (targetMembership.projectRole === 'Project Admin') {
        const otherAdmins = members.filter(
          (m) => m.projectRole === 'Project Admin' && m.userId !== targetUserId
        );
        if (otherAdmins.length === 0) {
          if (!replacementAdminUserId || replacementAdminUserId === targetUserId) {
            const err = new Error(
              'Cannot remove the last Project Admin without assigning another Project Admin.'
            );
            err.statusCode = 409;
            throw err;
          }
          const replacement = members.find((m) => m.userId === replacementAdminUserId);
          if (!replacement) {
            const err = new Error(
              'replacementAdminUserId must be an existing member of this project.'
            );
            err.statusCode = 422;
            throw err;
          }
          await replacement.update({ projectRole: 'Project Admin' }, { transaction });
        }
      }

      await targetMembership.destroy({ transaction });
    });

    return res.json({ message: 'Project member removed.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listProjects,
  createProject,
  getProjectById,
  updateProject,
  archiveProject,
  restoreProject,
  listProjectMembers,
  addProjectMember,
  updateProjectMemberRole,
  removeProjectMember,
};
