'use strict';

const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { db, getSettings, setSettings } = require('../lib/db');
const { deriveDates, parseISODate, toISODate } = require('../lib/dates');
const {
  findAdmin,
  verifyPassword,
  changePassword,
  requireAuth
} = require('../lib/auth');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

/* ------------------------------------------------------------------ *
 * Auth
 * ------------------------------------------------------------------ */

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please wait 15 minutes.' }
});

router.post('/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  const admin = findAdmin(username);

  if (!admin || !verifyPassword(password || '', admin.password_hash)) {
    return res.status(401).json({ ok: false, error: 'Invalid username or password.' });
  }

  req.session.regenerate((err) => {
    if (err) return res.status(500).json({ ok: false, error: 'Session error.' });
    req.session.adminId = admin.id;
    req.session.username = admin.username;
    res.json({ ok: true, username: admin.username });
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('sid');
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  if (req.session && req.session.adminId) {
    return res.json({ ok: true, authenticated: true, username: req.session.username });
  }
  res.json({ ok: true, authenticated: false });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const admin = findAdmin(req.session.username);

  if (!admin || !verifyPassword(currentPassword || '', admin.password_hash)) {
    return res.status(400).json({ ok: false, error: 'Current password is incorrect.' });
  }
  if (!newPassword || String(newPassword).length < 8) {
    return res
      .status(400)
      .json({ ok: false, error: 'New password must be at least 8 characters.' });
  }

  changePassword(admin.username, newPassword);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Settings (the editable constants)
 * ------------------------------------------------------------------ */

router.get('/settings', requireAuth, (req, res) => {
  res.json({ ok: true, settings: getSettings() });
});

router.put('/settings', requireAuth, (req, res) => {
  const allowed = [
    'module_type',
    'module_grade',
    'ship_to_country',
    'importer_name',
    'production_offset_months',
    'shipment_offset_months'
  ];
  const patch = {};

  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = String(req.body[key]).trim();
  }

  for (const key of ['production_offset_months', 'shipment_offset_months']) {
    if (patch[key] !== undefined) {
      const n = Number(patch[key]);
      if (!Number.isInteger(n) || n < 0 || n > 120) {
        return res
          .status(400)
          .json({ ok: false, error: `${key} must be a whole number between 0 and 120.` });
      }
    }
  }

  if (!Object.keys(patch).length) {
    return res.status(400).json({ ok: false, error: 'Nothing to update.' });
  }

  res.json({ ok: true, settings: setSettings(patch) });
});

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** Build a full module row from partial input, filling gaps from settings. */
function buildRecord(input, settings, uploadDate) {
  const prodMonths = Number(settings.production_offset_months);
  const shipMonths = Number(settings.shipment_offset_months);
  const derived = deriveDates(uploadDate, prodMonths, shipMonths);

  // An explicit date on the input wins; otherwise use the derived one.
  const explicitProd = parseISODate(input.date_of_production || input.dateOfProduction);
  const explicitShip = parseISODate(input.date_of_shipment || input.dateOfShipment);

  return {
    serial_number: String(input.serial_number || input.serialNumber || '').trim(),
    module_type: String(input.module_type || input.moduleType || settings.module_type).trim(),
    module_grade: String(input.module_grade || input.moduleGrade || settings.module_grade).trim(),
    ship_to_country: String(
      input.ship_to_country || input.shipToCountry || settings.ship_to_country
    ).trim(),
    importer_name: String(
      input.importer_name || input.importerName || settings.importer_name
    ).trim(),
    date_of_production: explicitProd ? toISODate(explicitProd) : derived.date_of_production,
    date_of_shipment: explicitShip ? toISODate(explicitShip) : derived.date_of_shipment
  };
}

const insertStmt = db.prepare(`
  INSERT INTO modules
    (serial_number, module_type, module_grade, ship_to_country,
     importer_name, date_of_production, date_of_shipment)
  VALUES
    (@serial_number, @module_type, @module_grade, @ship_to_country,
     @importer_name, @date_of_production, @date_of_shipment)
`);

/** Insert many rows in one transaction, reporting per-row outcomes. */
function bulkInsert(records, mode) {
  const result = { inserted: 0, updated: 0, skipped: 0, errors: [] };

  const updateStmt = db.prepare(`
    UPDATE modules SET
      module_type = @module_type,
      module_grade = @module_grade,
      ship_to_country = @ship_to_country,
      importer_name = @importer_name,
      date_of_production = @date_of_production,
      date_of_shipment = @date_of_shipment,
      updated_at = datetime('now')
    WHERE serial_number = @serial_number COLLATE NOCASE
  `);

  const existsStmt = db.prepare(
    'SELECT id FROM modules WHERE serial_number = ? COLLATE NOCASE'
  );

  const tx = db.transaction((rows) => {
    rows.forEach((rec, i) => {
      const line = i + 1;

      if (!rec.serial_number) {
        result.errors.push({ line, error: 'Missing serial number.' });
        return;
      }

      const exists = existsStmt.get(rec.serial_number);

      if (exists) {
        if (mode === 'update') {
          updateStmt.run(rec);
          result.updated++;
        } else {
          result.skipped++;
          result.errors.push({
            line,
            serial: rec.serial_number,
            error: 'Duplicate serial number — skipped.'
          });
        }
        return;
      }

      try {
        insertStmt.run(rec);
        result.inserted++;
      } catch (err) {
        result.errors.push({ line, serial: rec.serial_number, error: err.message });
      }
    });
  });

  tx(records);
  return result;
}

/* ------------------------------------------------------------------ *
 * Modules: list / create / update / delete
 * ------------------------------------------------------------------ */

router.get('/modules', requireAuth, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 25));
  const offset = (page - 1) * limit;
  const search = String(req.query.search || '').trim();

  let where = '';
  const params = {};
  if (search) {
    where = `WHERE serial_number LIKE @q OR importer_name LIKE @q OR module_type LIKE @q`;
    params.q = `%${search}%`;
  }

  const total = db.prepare(`SELECT COUNT(*) AS n FROM modules ${where}`).get(params).n;
  const rows = db
    .prepare(
      `SELECT * FROM modules ${where} ORDER BY created_at DESC, id DESC
       LIMIT @limit OFFSET @offset`
    )
    .all({ ...params, limit, offset });

  res.json({ ok: true, total, page, limit, pages: Math.ceil(total / limit) || 1, rows });
});

router.get('/modules/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM modules WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ ok: false, error: 'Not found.' });
  res.json({ ok: true, row });
});

router.post('/modules', requireAuth, (req, res) => {
  const settings = getSettings();
  const rec = buildRecord(req.body || {}, settings, new Date());

  if (!rec.serial_number) {
    return res.status(400).json({ ok: false, error: 'Serial number is required.' });
  }

  const exists = db
    .prepare('SELECT id FROM modules WHERE serial_number = ? COLLATE NOCASE')
    .get(rec.serial_number);
  if (exists) {
    return res.status(409).json({ ok: false, error: 'That serial number already exists.' });
  }

  const info = insertStmt.run(rec);
  const row = db.prepare('SELECT * FROM modules WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json({ ok: true, row });
});

router.put('/modules/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM modules WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Not found.' });

  const b = req.body || {};
  const next = {
    serial_number: String(b.serial_number ?? existing.serial_number).trim(),
    module_type: String(b.module_type ?? existing.module_type).trim(),
    module_grade: String(b.module_grade ?? existing.module_grade).trim(),
    ship_to_country: String(b.ship_to_country ?? existing.ship_to_country).trim(),
    importer_name: String(b.importer_name ?? existing.importer_name).trim(),
    date_of_production: String(b.date_of_production ?? existing.date_of_production).trim(),
    date_of_shipment: String(b.date_of_shipment ?? existing.date_of_shipment).trim()
  };

  if (!next.serial_number) {
    return res.status(400).json({ ok: false, error: 'Serial number is required.' });
  }
  for (const key of ['date_of_production', 'date_of_shipment']) {
    if (!parseISODate(next[key])) {
      return res.status(400).json({ ok: false, error: `${key} must be a valid YYYY-MM-DD date.` });
    }
  }

  const clash = db
    .prepare('SELECT id FROM modules WHERE serial_number = ? COLLATE NOCASE AND id != ?')
    .get(next.serial_number, req.params.id);
  if (clash) {
    return res.status(409).json({ ok: false, error: 'Another record already uses that serial number.' });
  }

  db.prepare(
    `UPDATE modules SET
       serial_number = @serial_number,
       module_type = @module_type,
       module_grade = @module_grade,
       ship_to_country = @ship_to_country,
       importer_name = @importer_name,
       date_of_production = @date_of_production,
       date_of_shipment = @date_of_shipment,
       updated_at = datetime('now')
     WHERE id = @id`
  ).run({ ...next, id: req.params.id });

  res.json({
    ok: true,
    row: db.prepare('SELECT * FROM modules WHERE id = ?').get(req.params.id)
  });
});

router.delete('/modules/:id', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM modules WHERE id = ?').run(req.params.id);
  if (!info.changes) return res.status(404).json({ ok: false, error: 'Not found.' });
  res.json({ ok: true });
});

/** Reset the query counter for one record. */
router.post('/modules/:id/reset-count', requireAuth, (req, res) => {
  const info = db
    .prepare('UPDATE modules SET query_times = 0, last_queried_at = NULL WHERE id = ?')
    .run(req.params.id);
  if (!info.changes) return res.status(404).json({ ok: false, error: 'Not found.' });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Bulk import: plain list, CSV, JSON
 * ------------------------------------------------------------------ */

/** Minimal CSV parser handling quoted fields and embedded commas/newlines. */
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }

  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

const HEADER_ALIASES = {
  'serial number': 'serial_number',
  serial: 'serial_number',
  serialnumber: 'serial_number',
  serial_number: 'serial_number',
  'module type': 'module_type',
  moduletype: 'module_type',
  module_type: 'module_type',
  'module grade': 'module_grade',
  modulegrade: 'module_grade',
  module_grade: 'module_grade',
  'ship to country': 'ship_to_country',
  shiptocountry: 'ship_to_country',
  ship_to_country: 'ship_to_country',
  country: 'ship_to_country',
  "importer's name": 'importer_name',
  'importer name': 'importer_name',
  importername: 'importer_name',
  importer_name: 'importer_name',
  importer: 'importer_name',
  'date of production': 'date_of_production',
  dateofproduction: 'date_of_production',
  date_of_production: 'date_of_production',
  'date of shipment': 'date_of_shipment',
  dateofshipment: 'date_of_shipment',
  date_of_shipment: 'date_of_shipment'
};

function normaliseHeader(h) {
  const key = String(h || '').trim().toLowerCase();
  return HEADER_ALIASES[key] || null;
}

/**
 * Bulk import. Accepts, in `req.body`:
 *   - format: 'list' | 'csv' | 'json'
 *   - text:   the pasted content (or an uploaded file via `file`)
 *   - mode:   'skip' (default) | 'update'  — what to do with existing serials
 */
router.post('/import', requireAuth, upload.single('file'), (req, res) => {
  const settings = getSettings();
  const uploadDate = new Date();
  const mode = req.body.mode === 'update' ? 'update' : 'skip';
  const format = String(req.body.format || 'list').toLowerCase();

  let text = req.body.text || '';
  if (req.file) text = req.file.buffer.toString('utf8');
  text = String(text).trim();

  if (!text) {
    return res.status(400).json({ ok: false, error: 'Nothing to import — paste data or choose a file.' });
  }

  let inputs = [];

  try {
    if (format === 'json') {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : parsed.modules;
      if (!Array.isArray(arr)) {
        return res.status(400).json({
          ok: false,
          error: 'JSON must be an array of objects, or { "modules": [ ... ] }.'
        });
      }
      inputs = arr;
    } else if (format === 'csv') {
      const rows = parseCSV(text);
      if (!rows.length) {
        return res.status(400).json({ ok: false, error: 'CSV appears to be empty.' });
      }

      const mapped = rows[0].map(normaliseHeader);
      const hasHeader = mapped.some((m) => m !== null);

      if (!hasHeader) {
        // Headerless: treat the first column as the serial number.
        inputs = rows.map((r) => ({ serial_number: r[0] }));
      } else {
        if (!mapped.includes('serial_number')) {
          return res.status(400).json({
            ok: false,
            error: 'CSV header must include a "Serial Number" column.'
          });
        }
        inputs = rows.slice(1).map((r) => {
          const obj = {};
          mapped.forEach((key, idx) => {
            if (key) obj[key] = r[idx];
          });
          return obj;
        });
      }
    } else {
      // 'list' — one serial per line (commas and semicolons also split).
      inputs = text
        .split(/[\r\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((serial) => ({ serial_number: serial }));
    }
  } catch (err) {
    return res.status(400).json({ ok: false, error: `Could not parse input: ${err.message}` });
  }

  if (!inputs.length) {
    return res.status(400).json({ ok: false, error: 'No rows found in the input.' });
  }
  if (inputs.length > 20000) {
    return res.status(400).json({ ok: false, error: 'Too many rows (max 20,000 per import).' });
  }

  const records = inputs.map((input) => buildRecord(input, settings, uploadDate));
  const result = bulkInsert(records, mode);

  res.json({ ok: true, total: records.length, ...result });
});

/* ------------------------------------------------------------------ *
 * Export + stats
 * ------------------------------------------------------------------ */

router.get('/export', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM modules ORDER BY id').all();
  const headers = [
    'Serial Number', 'Module Type', 'Module Grade', 'Ship To Country',
    "Importer's Name", 'Date of Production', 'Date of Shipment',
    'Query Times', 'Last Queried', 'Created'
  ];

  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push([
      r.serial_number, r.module_type, r.module_grade, r.ship_to_country,
      r.importer_name, r.date_of_production, r.date_of_shipment,
      r.query_times, r.last_queried_at || '', r.created_at
    ].map(esc).join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="modules.csv"');
  res.send('﻿' + lines.join('\r\n'));
});

router.get('/stats', requireAuth, (req, res) => {
  const totalModules = db.prepare('SELECT COUNT(*) AS n FROM modules').get().n;
  const totalQueries = db.prepare('SELECT COALESCE(SUM(query_times), 0) AS n FROM modules').get().n;
  const failedLookups = db.prepare('SELECT COUNT(*) AS n FROM query_log WHERE found = 0').get().n;
  const recent = db
    .prepare('SELECT serial_number, found, queried_at FROM query_log ORDER BY id DESC LIMIT 15')
    .all();
  const topQueried = db
    .prepare(
      `SELECT serial_number, query_times FROM modules
        WHERE query_times > 0 ORDER BY query_times DESC LIMIT 10`
    )
    .all();

  res.json({ ok: true, totalModules, totalQueries, failedLookups, recent, topQueried });
});

module.exports = router;
