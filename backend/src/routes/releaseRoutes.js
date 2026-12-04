const express = require('express');
const {
  getReleases,
  getReleaseById,
  createRelease,
  archiveRelease,
} = require('../controllers/releaseController');
const { protect } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.get('/', getReleases);
router.get('/:id', getReleaseById);
router.post('/', createRelease);
router.patch('/:id/archive', archiveRelease);

module.exports = router;
