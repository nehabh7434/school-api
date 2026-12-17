const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const userRepo = require('../repositories/userRepository');
const getAccessTokenSecret = require('../config/accessTokenSecret');

const ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const REFRESH_TOKEN_EXPIRES_DAYS = parseInt(process.env.REFRESH_TOKEN_EXPIRES_DAYS || '30', 10);

function signAccessToken(payload) {
  return jwt.sign(payload, getAccessTokenSecret(), { expiresIn: ACCESS_TOKEN_EXPIRES_IN });
}

function makeRefreshToken() {
  // random token string
  return uuidv4() + '.' + crypto.randomBytes(32).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function register({ email, password }) {
  const existing = await userRepo.getUserByEmail(email);
  if (existing) {
    const err = new Error('User already exists');
    err.statusCode = 409;
    throw err;
  }
  const salt = await bcrypt.genSalt(10);
  const password_hash = await bcrypt.hash(password, salt);
  const id = await userRepo.createUser({ email, password_hash, role: 'viewer' });
  return { id, email };
}

async function login({ email, password }) {
  const user = await userRepo.getUserByEmail(email);
  if (!user) {
    const err = new Error('Invalid credentials');
    err.statusCode = 401;
    throw err;
  }
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) {
    const err = new Error('Invalid credentials');
    err.statusCode = 401;
    throw err;
  }
  const accessToken = signAccessToken({ sub: user.id, role: user.role });
  const refreshToken = makeRefreshToken();
  const token_hash = hashToken(refreshToken);
  const expires_at = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
  await userRepo.saveRefreshToken({ user_id: user.id, token_hash, expires_at });
  return { accessToken, refreshToken, user: { id: user.id, email: user.email, role: user.role } };
}

async function refresh(oldRefreshToken) {
  const token_hash = hashToken(oldRefreshToken);
  const row = await userRepo.findRefreshToken(token_hash);
  if (!row || row.revoked) {
    const err = new Error('Invalid refresh token');
    err.statusCode = 401;
    throw err;
  }
  if (new Date(row.expires_at) < new Date()) {
    const err = new Error('Refresh token expired');
    err.statusCode = 401;
    throw err;
  }
  // rotate: revoke old and issue new
  await userRepo.revokeRefreshToken(row.id);
  const user = await userRepo.getUserById(row.user_id);
  const accessToken = signAccessToken({ sub: user.id, role: user.role });
  const refreshToken = makeRefreshToken();
  const new_hash = hashToken(refreshToken);
  const expires_at = new Date(Date.now() + REFRESH_TOKEN_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
  await userRepo.saveRefreshToken({ user_id: user.id, token_hash: new_hash, expires_at });
  return { accessToken, refreshToken, user: { id: user.id, email: user.email, role: user.role } };
}

module.exports = {
  register,
  login,
  refresh,
};
