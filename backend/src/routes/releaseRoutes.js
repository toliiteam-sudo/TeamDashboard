const express = require('express');
const {
  getReleases,
  getReleaseById,
  createRelease,
  archiveRelease,
} = require('../controllers/releaseController');
const { protect } = require('../middleware/auth');
const { requireProjectAccess } = require('../middleware/projectContext');

const router = express.Router();

const requireWritePermission = (req, res, next) => {
  if (!req.projectCapabilities?.canWriteWork) {
    return res.status(403).json({ message: 'Read-only project members cannot manage releases.' });
  }
  return next();
};

router.use(protect);
router.get('/', requireProjectAccess({ source: 'context' }), getReleases);
router.get('/:id', getReleaseById);
router.post(
  '/',
  requireProjectAccess({ source: 'context', requireActive: true }),
  requireWritePermission,
  createRelease
);
router.patch('/:id/archive', archiveRelease);

module.exports = router;
