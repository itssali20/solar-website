'use strict';

const bcrypt = require('bcryptjs');
const { db } = require('./db');

function findAdmin(username) {
  return db
    .prepare('SELECT * FROM admins WHERE username = ?')
    .get(String(username || '').trim());
}

function createAdmin(username, password) {
  const hash = bcrypt.hashSync(password, 10);
  return db
    .prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)')
    .run(String(username).trim(), hash);
}

function verifyPassword(password, hash) {
  return bcrypt.compareSync(String(password), hash);
}

function changePassword(username, newPassword) {
  const hash = bcrypt.hashSync(String(newPassword), 10);
  return db
    .prepare('UPDATE admins SET password_hash = ? WHERE username = ?')
    .run(hash, String(username).trim());
}

function adminCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM admins').get().n;
}

/** Express guard for admin-only routes. */
function requireAuth(req, res, next) {
  if (req.session && req.session.adminId) return next();
  return res.status(401).json({ ok: false, error: 'Not authenticated.' });
}

module.exports = {
  findAdmin,
  createAdmin,
  verifyPassword,
  changePassword,
  adminCount,
  requireAuth
};
