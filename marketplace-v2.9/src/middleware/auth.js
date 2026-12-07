const { appPool } = require('../config/db');
const { fail } = require('../utils/response');

async function sessionUser(req) {
  const u = req.session && req.session.user;
  if (!u) return null;
  const [rows] = await appPool.query('SELECT account_status, role, name, UNIX_TIMESTAMP(password_changed_at) * 1000 AS pw_ms FROM users WHERE user_id = ?', [u.user_id]);
  if (rows.length === 0 || rows[0].account_status !== 'ACTIVE') {
    await new Promise((resolve) => req.session.destroy(resolve));
    return null;
  }
  if (rows[0].pw_ms && (u.authAt || 0) < Number(rows[0].pw_ms)) {            // the password was changed after this login
    await new Promise((resolve) => req.session.destroy(resolve));
    return null;
  }
  u.role = rows[0].role;           // keep role in sync with the database
  u.name = rows[0].name;
  return u;
}

async function requireAuth(req, res, next) {
  try {
    const u = await sessionUser(req);
    if (!u) return fail(res, 401, 'Please log in to continue.');
    req.user = u;
    next();
  } catch (err) { next(err); }
}

async function requireAdmin(req, res, next) {
  try {
    const u = await sessionUser(req);
    if (!u) return fail(res, 401, 'Please log in to continue.');
    if (u.role !== 'ADMIN') return fail(res, 403, 'You do not have permission to do that.');
    req.user = u;
    next();
  } catch (err) { next(err); }
}

async function requireDeveloper(req, res, next) {
  try {
    const u = await sessionUser(req);
    if (!u) return fail(res, 401, 'Please log in to continue.');
    if (u.role !== 'DEVELOPER') return fail(res, 403, 'You do not have permission to do that.');
    req.user = u;
    next();
  } catch (err) { next(err); }
}

async function optionalAuth(req, res, next) {
  try { req.user = await sessionUser(req); next(); } catch (err) { next(err); }
}

module.exports = { sessionUser, requireAuth, requireAdmin, requireDeveloper, optionalAuth };
