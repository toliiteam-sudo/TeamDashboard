const express = require('express');
const {
  listMcpCredentials,
  createMcpCredential,
  rotateMcpCredential,
  revokeMcpCredential,
} = require('../controllers/mcpCredentialController');
const { protect, authorizeRoles } = require('../middleware/auth');

const router = express.Router();

router.use(protect, authorizeRoles('Administrator'));

router.get('/', listMcpCredentials);
router.post('/', createMcpCredential);
router.post('/:id/rotate', rotateMcpCredential);
router.post('/:id/revoke', revokeMcpCredential);

module.exports = router;
