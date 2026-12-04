const express = require('express');
const {
  getUsers,
  getTeamOverview,
  inviteMember,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  updateMyProfile,
  updateMemberRole,
} = require('../controllers/userController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.get('/', getUsers);
router.get('/team', getTeamOverview);
router.post('/invite', inviteMember);
router.patch('/profile', updateMyProfile);
router.patch('/:id/role', updateMemberRole);
router.get('/notifications', getNotifications);
router.patch('/notifications/read-all', markAllNotificationsRead);
router.patch('/notifications/:id/read', markNotificationRead);

module.exports = router;
