const jwt = require('jsonwebtoken');
const { User } = require('../models/sql');
const { serializeUser } = require('../utils/sqlSerializers');
const { getJwtSecret } = require('../middleware/auth');

const signToken = (userId) =>
  jwt.sign({ id: userId }, getJwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required.' });
    }

    const user = await User.findOne({
      where: { email: email.toLowerCase().trim() },
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const valid = await user.comparePassword(password);
    if (!valid) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const token = signToken(user.id);
    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
};

const getGoogleClientId = () =>
  (process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || '').trim();

const getGoogleConfig = async (_req, res) => {
  const clientId = getGoogleClientId();
  res.json({ enabled: Boolean(clientId), clientId: clientId || null });
};

const verifyGoogleIdToken = async (credential, clientId, fetchImpl = fetch) => {
  const response = await fetchImpl(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
  );
  if (!response.ok) {
    return null;
  }
  const payload = await response.json();
  const validIssuer =
    payload.iss === 'accounts.google.com' || payload.iss === 'https://accounts.google.com';
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!validIssuer || payload.aud !== clientId || !emailVerified || !payload.email) {
    return null;
  }
  return payload;
};

const googleLogin = async (req, res, next) => {
  try {
    const clientId = getGoogleClientId();
    if (!clientId) {
      return res.status(503).json({ message: 'Google Sign-In is not configured.' });
    }

    const { credential } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ message: 'Google credential is required.' });
    }

    const payload = await verifyGoogleIdToken(credential, clientId);
    if (!payload) {
      return res.status(401).json({ message: 'Invalid or unverified Google token.' });
    }

    const user = await User.findOne({
      where: { email: payload.email.toLowerCase().trim() },
    });
    if (!user || !user.isActive) {
      return res.status(401).json({
        message: 'No active dashboard account matches this Google email.',
      });
    }

    if (
      User.rawAttributes.avatarUrl &&
      typeof payload.picture === 'string' &&
      payload.picture.startsWith('https://')
    ) {
      const nextUrl = payload.picture.slice(0, 512);
      if (user.avatarUrl !== nextUrl) {
        user.avatarUrl = nextUrl;
        await user.save();
      }
    }

    const token = signToken(user.id);
    res.json({ token, user: serializeUser(user) });
  } catch (err) {
    next(err);
  }
};

const getMe = async (req, res) => {
  res.json({ user: req.user });
};

module.exports = { login, getMe, getGoogleConfig, googleLogin, verifyGoogleIdToken };
