const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcrypt');
const { appPool } = require('../config/db');
const { ok, fail } = require('../utils/response');
const { sessionUser } = require('../middleware/auth');
const { normalizePhone, cleanText, phoneProblem, addressProblem, passwordProblem } = require('../utils/validators');

const router = express.Router();

/* ---------- validation ---------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Only SIIT and Thammasat addresses can sign up. To change the list, set in .env:
//   ALLOWED_EMAIL_DOMAINS=g.siit.tu.ac.th,dome.tu.ac.th      (use * to allow any email)
const DEFAULT_DOMAINS = 'g.siit.tu.ac.th,dome.tu.ac.th';
function emailProblem(email) {
  if (!email || email.length > 100 || !EMAIL_RE.test(email)) return 'Please enter a valid email address.';
  const list = (process.env.ALLOWED_EMAIL_DOMAINS || DEFAULT_DOMAINS).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (list.includes('*')) return null;
  if (!list.includes(email.split('@')[1])) return 'Please sign up with your SIIT or TU email (' + list.map((d) => '@' + d).join(' or ') + ').';
  return null;
}
/* ---------- simple brute-force guard: 10 failed logins / 15 min per email+address ---------- */
const attempts = new Map();
const WINDOW = 15 * 60 * 1000;
const tooMany = (k) => { const a = attempts.get(k); return !!a && Date.now() - a.first < WINDOW && a.n >= 10; };
const noteFail = (k) => { const a = attempts.get(k); if (!a || Date.now() - a.first >= WINDOW) attempts.set(k, { n: 1, first: Date.now() }); else a.n += 1; };

const DUMMY_HASH = '$2b$10$FiaF72XZ33IybZ.urL9gy.L5WLsOrGihuTLZNqmc3y5qDrAt/7sIS';

async function startSession(req, res, user, message, status = 200) {
  const [r] = await appPool.query('SELECT UNIX_TIMESTAMP(password_changed_at) * 1000 AS ms FROM users WHERE user_id = ?', [user.user_id]);
  const authAt = Math.max(Date.now(), r[0] && r[0].ms ? Number(r[0].ms) + 1 : 0);     // must be later than the last password change
  req.session.regenerate((err) => {
    if (err) return fail(res, 500, 'Could not start your session.');
    req.session.user = { user_id: user.user_id, name: user.name, role: user.role, authAt };
    req.session.save(() => ok(res, { user: { user_id: user.user_id, name: user.name, role: user.role } }, message, status));
  });
}

router.post('/signup', async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const phone = normalizePhone(req.body.phone), address = cleanText(req.body.address);
    if (name.length < 2 || name.length > 100) return fail(res, 400, 'Please enter your name (2 to 100 characters).');
    const e = emailProblem(email); if (e) return fail(res, 400, e);
    const ph = phoneProblem(phone); if (ph) return fail(res, 400, ph);
    const ad = addressProblem(address); if (ad) return fail(res, 400, ad);
    const p = passwordProblem(password); if (p) return fail(res, 400, p);
    const hash = await bcrypt.hash(password, 10);
    const [r] = await appPool.query('INSERT INTO users (name, email, phone, address, password_hash) VALUES (?, ?, ?, ?, ?)', [name, email, phone, address, hash]);
    return await startSession(req, res, { user_id: r.insertId, name, role: 'USER' }, 'Account created', 201);
  } catch (err) {
    if (err.errno === 1062) return fail(res, 409, 'That email is already registered.');
    console.error(err); return fail(res, 500, 'Internal server error');
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const key = `${email}|${req.ip}`;
    if (tooMany(key)) return fail(res, 429, 'Too many attempts. Please try again in a few minutes.');
    const [rows] = await appPool.query('SELECT user_id, name, password_hash, role, account_status FROM users WHERE email = ?', [email]);
    const u = rows[0];
    const good = await bcrypt.compare(password, u ? u.password_hash : DUMMY_HASH);
    if (!u || !good) { noteFail(key); return fail(res, 401, 'Incorrect email or password.'); }
    if (u.account_status !== 'ACTIVE') return fail(res, 403, 'This account has been suspended.');
    attempts.delete(key);
    return await startSession(req, res, u, 'Logged in');
  } catch (err) { console.error(err); return fail(res, 500, 'Internal server error'); }
});

/* ---------- forgot password: no email, the next screen is the new-password form ---------- */
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const forgotByIp = new Map();

router.post('/forgot', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = normalizePhone(req.body.phone);
    if (!email || email.length > 100 || !EMAIL_RE.test(email)) return fail(res, 400, 'Please enter a valid email address.');
    if (phoneProblem(phone)) return fail(res, 400, phoneProblem(phone));
    const a = forgotByIp.get(req.ip);
    if (a && Date.now() - a.first < WINDOW && a.n >= 10) return fail(res, 429, 'Too many tries. Please wait a few minutes.');
    if (!a || Date.now() - a.first >= WINDOW) forgotByIp.set(req.ip, { n: 1, first: Date.now() }); else a.n += 1;
    // Nothing is emailed, so the person must prove who they are with a second detail: the phone number on the account.
    // Each failure has its own clear message. Administrator and Developer accounts cannot be reset here at all.
    const [rows] = await appPool.query('SELECT user_id, phone, role, account_status FROM users WHERE email = ?', [email]);
    const u = rows[0];
    if (!u) return fail(res, 400, 'No account was found with that email. Check the spelling (for example @g.siit.tu.ac.th) or sign up.');
    if (u.account_status !== 'ACTIVE') return fail(res, 403, 'This account is suspended. Please contact an administrator.');
    if (u.role !== 'USER') return fail(res, 403, 'This account cannot be reset online. Please contact the project administrator.');
    if (!u.phone) return fail(res, 400, 'This account has no phone number saved, so it cannot be verified. Please contact an administrator.');
    if (u.phone !== phone) return fail(res, 400, 'That phone number does not match the one saved on this account.');
    const rows0 = [u];
    const token = crypto.randomBytes(32).toString('hex');               // proves the next request comes from this screen
    await appPool.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [rows0[0].user_id]);
    await appPool.query('INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))', [rows0[0].user_id, sha256(token)]);
    return ok(res, { token });
  } catch (err) { console.error(err); return fail(res, 500, 'Internal server error'); }
});

router.post('/reset', async (req, res) => {
  const token = String(req.body.token || ''), password = String(req.body.password || '');
  const p = passwordProblem(password); if (p) return fail(res, 400, p);
  const bad = 'Time ran out. Please enter your email again.';
  if (!/^[a-f0-9]{64}$/.test(token)) return fail(res, 400, bad);
  let conn, userId;
  try {
    conn = await appPool.getConnection();
    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() FOR UPDATE', [sha256(token)]);
    if (!rows[0]) { await conn.rollback(); return fail(res, 400, bad); }
    userId = rows0[0].user_id;
    const hash = await bcrypt.hash(password, 10);
    await conn.query('UPDATE users SET password_hash = ?, password_changed_at = NOW(3) WHERE user_id = ?', [hash, userId]);
    await conn.query('UPDATE password_resets SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [userId]);
    await conn.commit();
  } catch (err) { if (conn) await conn.rollback().catch(() => {}); console.error(err); return fail(res, 500, 'Internal server error'); }
  finally { if (conn) conn.release(); }
  const [u] = await appPool.query('SELECT user_id, name, role, account_status FROM users WHERE user_id = ?', [userId]);
  if (!u[0] || u[0].account_status !== 'ACTIVE') return fail(res, 403, 'This account has been suspended.');
  return await startSession(req, res, u[0], 'Password changed');      // logged in straight away
});

router.post('/logout', (req, res) => {
  const done = () => { res.clearCookie('campus.sid'); return ok(res, null, 'Logged out'); };
  if (!req.session) return done();
  req.session.destroy(done);
});

// Never 401: the pages call this to find out who (if anyone) is logged in.
router.get('/me', async (req, res) => {
  try { return ok(res, { user: await sessionUser(req) }); }
  catch (err) { console.error(err); return fail(res, 500, 'Internal server error'); }
});

module.exports = router;
