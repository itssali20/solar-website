'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

// In production the database must live on a persistent volume, not inside the
// deployed code (which is replaced on every deploy). Point DATA_DIR at the
// volume's mount path; locally it defaults to ./data.
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'solar.db');
console.log('[db] using', DB_PATH);

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS modules (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    serial_number     TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    module_type       TEXT    NOT NULL,
    module_grade      TEXT    NOT NULL,
    ship_to_country   TEXT    NOT NULL,
    importer_name     TEXT    NOT NULL,
    -- Frozen at upload time: production = upload - 2 months, shipment = upload - 1 month.
    date_of_production TEXT   NOT NULL,
    date_of_shipment   TEXT   NOT NULL,
    query_times       INTEGER NOT NULL DEFAULT 0,
    last_queried_at   TEXT,
    created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at        TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_modules_serial ON modules (serial_number);

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admins (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS query_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    serial_number TEXT NOT NULL,
    found         INTEGER NOT NULL,
    ip            TEXT,
    queried_at    TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_query_log_time ON query_log (queried_at);
`);

/* ---------- Settings (editable constants) ---------- */

// Defaults. Admin can change these in the panel; they prefill every new serial.
const DEFAULT_SETTINGS = {
  module_type: 'CS6R-410MS',
  module_grade: 'A',
  ship_to_country: 'Pakistan',
  importer_name: 'Solar Import Co.',
  production_offset_months: '2',
  shipment_offset_months: '1'
};

const insertSetting = db.prepare(
  'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
);
for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
  insertSetting.run(key, value);
}

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const row of rows) out[row.key] = row.value;
  return out;
}

function setSettings(partial) {
  const stmt = db.prepare(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  );
  const tx = db.transaction((entries) => {
    for (const [key, value] of entries) stmt.run(key, String(value));
  });
  tx(Object.entries(partial));
  return getSettings();
}

module.exports = { db, getSettings, setSettings, DEFAULT_SETTINGS };
