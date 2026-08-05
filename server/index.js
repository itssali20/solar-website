'use strict';

require('dotenv').config();

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const cookieParser = require('cookie-parser');

const { db } = require('./lib/db');
const { adminCount, createAdmin } = require('./lib/auth');
const createSessionStore = require('./lib/session-store');
const publicRoutes = require('./routes/public');
const adminRoutes = require('./routes/admin');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Behind a reverse proxy (nginx, Render, etc.) so rate-limit and secure
// cookies see the real client IP.
app.set('trust proxy', 1);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

if (!process.env.SESSION_SECRET) {
  console.warn(
    '[warn] SESSION_SECRET is not set — using a random secret. ' +
    'Sessions will be invalidated on restart. Set it in .env for production.'
  );
}

if (process.env.NODE_ENV === 'production') {
  console.log(
    '[info] NODE_ENV=production: session cookies are HTTPS-only. ' +
    'Over plain HTTP, logins will appear to succeed but will not persist.'
  );
}

app.use(
  session({
    name: 'sid',
    // Persisted in SQLite so logins and captchas survive restarts and deploys.
    store: createSessionStore(session),
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    resave: false,
    saveUninitialized: true, // needed so the captcha can be stored pre-login
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 8
    }
  })
);

// Healthcheck for the platform's uptime probe.
app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});

app.use('/api', publicRoutes);
app.use('/api/admin', adminRoutes);

app.use(express.static(PUBLIC_DIR));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'admin.html'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ ok: false, error: 'Not found.' });
  }
  res.status(404).sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', err);
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ ok: false, error: 'File too large (max 5 MB).' });
  }
  res.status(500).json({ ok: false, error: 'Server error.' });
});

/** Create the first admin account if none exists. */
function bootstrapAdmin() {
  if (adminCount() > 0) return;

  const username = process.env.ADMIN_USERNAME || 'admin';
  const password =
    process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');

  createAdmin(username, password);

  console.log('\n' + '='.repeat(58));
  console.log('  Admin account created');
  console.log('  Username: ' + username);
  console.log('  Password: ' + password);
  console.log('  Change this after your first login.');
  console.log('='.repeat(58) + '\n');
}

bootstrapAdmin();

const server = app.listen(PORT, () => {
  console.log(`Customer page : http://localhost:${PORT}/`);
  console.log(`Admin panel   : http://localhost:${PORT}/admin`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = app;
