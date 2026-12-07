const express = require('express');
const bcrypt = require('bcrypt');
const { appPool } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { ok, fail } = require('../utils/response');
const { normalizePhone, cleanText, phoneProblem, addressProblem, passwordProblem } = require('../utils/validators');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

router.get('/profile', requireAuth, wrap(async (req, res) => {
  const [rows] = await appPool.query('SELECT name, email, phone, address, role, created_at FROM users WHERE user_id = ?', [req.user.user_id]);
  return ok(res, rows[0]);
}));

router.patch('/profile', requireAuth, wrap(async (req, res) => {
  const sets = [], vals = [];
  if (req.body.name !== undefined) {
    const n = cleanText(req.body.name);
    if (n.length < 2 || n.length > 100) return fail(res, 400, 'Please enter your name (2 to 100 characters).');
    sets.push('name = ?'); vals.push(n);
  }
  if (req.body.phone !== undefined) {
    const p = normalizePhone(req.body.phone), prob = phoneProblem(p);
    if (prob) return fail(res, 400, prob);
    sets.push('phone = ?'); vals.push(p);
  }
  if (req.body.address !== undefined) {
    const a = cleanText(req.body.address), prob = addressProblem(a);
    if (prob) return fail(res, 400, prob);
    sets.push('address = ?'); vals.push(a);
  }
  if (!sets.length) return fail(res, 400, 'Nothing to change.');
  await appPool.query(`UPDATE users SET ${sets.join(', ')} WHERE user_id = ?`, [...vals, req.user.user_id]);   // column names are fixed above, values use ?
  return ok(res, null, 'Profile saved');
}));

router.post('/profile/password', requireAuth, wrap(async (req, res) => {
  const current = String(req.body.current_password || ''), next = String(req.body.new_password || '');
  const prob = passwordProblem(next); if (prob) return fail(res, 400, prob);
  const [rows] = await appPool.query('SELECT password_hash FROM users WHERE user_id = ?', [req.user.user_id]);
  if (!rows[0] || !(await bcrypt.compare(current, rows[0].password_hash))) return fail(res, 403, 'Your current password is not correct.');
  if (current === next) return fail(res, 400, 'Please choose a different password from the current one.');
  await appPool.query('UPDATE users SET password_hash = ?, password_changed_at = NOW(3) WHERE user_id = ?', [await bcrypt.hash(next, 10), req.user.user_id]);
  const [t] = await appPool.query('SELECT UNIX_TIMESTAMP(password_changed_at) * 1000 AS ms FROM users WHERE user_id = ?', [req.user.user_id]);
  req.session.user.authAt = Math.max(Date.now(), Number(t[0].ms) + 1);     // this browser stays logged in, every other login ends
  return ok(res, null, 'Password changed');
}));

module.exports = router;
