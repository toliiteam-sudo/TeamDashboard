const express = require('express');
const {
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
} = require('../controllers/projectController');
const { protect, authorizeRoles } = require('../middleware/auth');
const { requireProjectAccess, requireProjectRole } = require('../middleware/projectContext');

const router = express.Router();

router.use(protect);

router.get('/', listProjects);
router.post('/', authorizeRoles('Administrator'), createProject);
router.get('/:id', requireProjectAccess({ source: 'param' }), getProjectById);
router.patch(
  '/:id',
  authorizeRoles('Administrator'),
  requireProjectAccess({ source: 'param', requireActive: true }),
  updateProject
);
router.post(
  '/:id/archive',
  authorizeRoles('Administrator'),
  requireProjectAccess({ source: 'param' }),
  archiveProject
);
router.post(
  '/:id/restore',
  authorizeRoles('Administrator'),
  requireProjectAccess({ source: 'param' }),
  restoreProject
);

router.get('/:id/members', requireProjectAccess({ source: 'param' }), listProjectMembers);
router.post(
  '/:id/members',
  requireProjectAccess({ source: 'param', requireActive: true }),
  requireProjectRole('Project Admin'),
  addProjectMember
);
router.patch(
  '/:id/members/:userId',
  requireProjectAccess({ source: 'param', requireActive: true }),
  requireProjectRole('Project Admin'),
  updateProjectMemberRole
);
router.delete(
  '/:id/members/:userId',
  requireProjectAccess({ source: 'param', requireActive: true }),
  requireProjectRole('Project Admin'),
  removeProjectMember
);

module.exports = router;
