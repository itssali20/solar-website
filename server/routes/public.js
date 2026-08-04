'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');
const { db } = require('../lib/db');
const { formatDateTime } = require('../lib/dates');

const router = express.Router();

const CHARSET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Issue a captcha: the answer is stored in the session, never sent to the client. */
router.get('/captcha', (req, res) => {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CHARSET[Math.floor(Math.random() * CHARSET.length)];
  }
  req.session.captcha = code;
  req.session.captchaIssuedAt = Date.now();

  // Only the glyphs are sent, so the client can draw them. The server keeps
  // the authoritative answer for validation.
  res.json({ ok: true, glyphs: code.split('') });
});

const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many attempts. Please wait a minute.' }
});

const CAPTCHA_TTL_MS = 10 * 60 * 1000;

router.post('/verify', verifyLimiter, (req, res) => {
  const serialRaw = String(req.body.serialNumber || '').trim();
  const captchaRaw = String(req.body.captcha || '').trim();

  if (!serialRaw) {
    return res.status(400).json({ ok: false, error: 'Please input the product serial number.' });
  }
  if (!captchaRaw) {
    return res.status(400).json({ ok: false, error: 'Please input the verification code.' });
  }

  const expected = req.session.captcha;
  const issuedAt = req.session.captchaIssuedAt || 0;

  // Single-use: clear immediately so a code can't be replayed.
  req.session.captcha = null;
  req.session.captchaIssuedAt = null;

  if (!expected || Date.now() - issuedAt > CAPTCHA_TTL_MS) {
    return res
      .status(400)
      .json({ ok: false, error: 'Verification code expired. Please try again.', refreshCaptcha: true });
  }
  if (captchaRaw.toLowerCase() !== String(expected).toLowerCase()) {
    return res
      .status(400)
      .json({ ok: false, error: 'The verification code is incorrect.', refreshCaptcha: true });
  }

  const row = db
    .prepare('SELECT * FROM modules WHERE serial_number = ? COLLATE NOCASE')
    .get(serialRaw);

  const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress || null;
  db.prepare(
    'INSERT INTO query_log (serial_number, found, ip) VALUES (?, ?, ?)'
  ).run(serialRaw, row ? 1 : 0, String(ip || '').slice(0, 64));

  if (!row) {
    return res.json({
      ok: true,
      found: false,
      message: 'No record found for this serial number.',
      refreshCaptcha: true
    });
  }

  // Count this lookup, then report the updated total.
  db.prepare(
    `UPDATE modules
        SET query_times = query_times + 1,
            last_queried_at = datetime('now')
      WHERE id = ?`
  ).run(row.id);

  const queryTimes = row.query_times + 1;

  res.json({
    ok: true,
    found: true,
    refreshCaptcha: true,
    data: {
      serialNumber: row.serial_number,
      moduleType: row.module_type,
      moduleGrade: row.module_grade,
      shipToCountry: row.ship_to_country,
      importerName: row.importer_name,
      dateOfProduction: row.date_of_production,
      dateOfShipment: row.date_of_shipment,
      queryDate: formatDateTime(new Date()),
      queryTimes
    }
  });
});

module.exports = router;
