const jwt = require('jsonwebtoken');
const { User } = require('../models/sql');
const { serializeUser } = require('../utils/sqlSerializers');
const { hasRole } = require('../utils/rolePermissions');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  return secret;
}

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!token) {
      return res.status(401).json({ message: 'Authentication required. Please sign in.' });
    }

    const decoded = jwt.verify(token, getJwtSecret());

    const userId = Number(decoded.id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(401).json({ message: 'Invalid or expired session.' });
    }

    const user = await User.findByPk(userId);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Invalid or expired session.' });
    }

    req.user = serializeUser(user);
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token.' });
  }
};

const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.some((r) => hasRole(req.user, r))) {
    return res.status(403).json({
      message: `Access restricted. Required role: ${roles.join(' or ')}.`,
    });
  }
  next();
};

module.exports = { protect, authorizeRoles, getJwtSecret };
