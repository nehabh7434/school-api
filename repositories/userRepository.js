const createPool = require('../config/db');

async function createUser({ email, password_hash, role = 'viewer' }) {
  const pool = createPool();
  const sql = 'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)';
  const [result] = await pool.query(sql, [email, password_hash, role]);
  return result.insertId;
}

async function getUserByEmail(email) {
  const pool = createPool();
  const [rows] = await pool.query('SELECT * FROM users WHERE email = ? LIMIT 1', [email]);
  return rows[0];
}

async function getUserById(id) {
  const pool = createPool();
  const [rows] = await pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return rows[0];
}

async function saveRefreshToken({ user_id, token_hash, expires_at }) {
  const pool = createPool();
  const sql = 'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked) VALUES (?, ?, ?, 0)';
  const [result] = await pool.query(sql, [user_id, token_hash, expires_at]);
  return result.insertId;
}

async function findRefreshToken(token_hash) {
  const pool = createPool();
  const [rows] = await pool.query('SELECT * FROM refresh_tokens WHERE token_hash = ? LIMIT 1', [token_hash]);
  return rows[0];
}

async function revokeRefreshToken(id) {
  const pool = createPool();
  await pool.query('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?', [id]);
}

module.exports = {
  createUser,
  getUserByEmail,
  getUserById,
  saveRefreshToken,
  findRefreshToken,
  revokeRefreshToken,
};
