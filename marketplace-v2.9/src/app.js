const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const authRoutes = require('./routes/authRoutes');
const productRoutes = require('./routes/productRoutes');
const extraRoutes = require('./routes/extraRoutes');
const payoutRoutes = require('./routes/payoutRoutes');
const devRoutes = require('./routes/devRoutes');
const profileRoutes = require('./routes/profileRoutes');
const { fail } = require('./utils/response');

// No secret is written in the code: it comes from .env. If it is missing, a random one is made for this run
// (everyone is logged out when the server restarts).
let SESSION_SECRET = process.env.SESSION_SECRET || process.env.DB_PASSWORD;
if (!SESSION_SECRET) {
  SESSION_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('SESSION_SECRET is not set in .env: using a random one for this run.');
}

const app = express();

app.set('trust proxy', 1);            // hub rule 4: the hub is an HTTPS proxy in front of the app
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true }));

// hub rule 6: files the app writes live under storage/ (the URL stays /uploads/...)
app.use('/uploads', express.static(path.join(process.cwd(), 'storage', 'uploads')));

app.use(session({
  name: 'campus.sid',
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: 'auto', maxAge: 24 * 60 * 60 * 1000 },
}));

app.get('/api/health', (req, res) => res.json({ success: true, message: 'OK', data: null }));
app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api', extraRoutes);
app.use('/api', payoutRoutes);
app.use('/api', devRoutes);
app.use('/api', profileRoutes);
app.use('/api', (req, res) => fail(res, 404, 'Route not found'));

// the web pages
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((req, res) => fail(res, 404, 'Route not found'));

// one place that turns errors (database triggers, uploads, anything unexpected) into clean replies
app.use((err, req, res, next) => {
  if (err.sqlState === '45000') {                         // messages written by our triggers
    const m = err.sqlMessage || err.message || '';
    const status = /own listing|only review/i.test(m) ? 403 : /not available|must be paid/i.test(m) ? 409 : 400;
    return fail(res, status, m);
  }
  if (err.name === 'MulterError') return fail(res, 400, err.code === 'LIMIT_FILE_SIZE' ? 'Each photo must be 5 MB or smaller.' : err.message);
  if (err.message && err.message.startsWith('Only JPG')) return fail(res, 400, err.message);
  if (err.errno === 1062) return fail(res, 409, 'That already exists.');
  if (err.errno === 1452) return fail(res, 404, 'That item or user was not found.');
  if (err.errno === 3819) return fail(res, 400, 'That value is not allowed.');
  if (err.type === 'entity.parse.failed') return fail(res, 400, 'Invalid request body.');
  console.error(err);
  return fail(res, 500, 'Internal server error');
});

module.exports = app;
