'use strict';

/**
 * Session store backed by the existing better-sqlite3 connection.
 *
 * express-session's default MemoryStore leaks memory and drops every session
 * on restart (so admins are logged out on each deploy). Rather than pull in
 * connect-sqlite3 — which depends on the legacy `sqlite3` package and its
 * vulnerable `tar`/`node-gyp` chain — this reuses the database we already have.
 */

const { db } = require('./db');

db.exec(`
  CREATE TABLE IF NOT EXISTS sessions (
    sid        TEXT PRIMARY KEY,
    data       TEXT    NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);
`);

const DEFAULT_TTL_MS = 1000 * 60 * 60 * 8;

module.exports = function createStore(session) {
  const Store = session.Store;

  const selectStmt = db.prepare('SELECT data, expires_at FROM sessions WHERE sid = ?');
  const upsertStmt = db.prepare(
    `INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at`
  );
  const deleteStmt = db.prepare('DELETE FROM sessions WHERE sid = ?');
  const touchStmt = db.prepare('UPDATE sessions SET expires_at = ? WHERE sid = ?');
  const pruneStmt = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const clearStmt = db.prepare('DELETE FROM sessions');
  const countStmt = db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE expires_at > ?');

  function expiryFor(sess) {
    if (sess && sess.cookie && sess.cookie.expires) {
      return new Date(sess.cookie.expires).getTime();
    }
    const maxAge = sess && sess.cookie && sess.cookie.maxAge;
    return Date.now() + (maxAge || DEFAULT_TTL_MS);
  }

  class SqliteStore extends Store {
    constructor() {
      super();
      // Drop expired rows hourly so the table cannot grow without bound.
      this.timer = setInterval(() => {
        try {
          pruneStmt.run(Date.now());
        } catch (err) {
          console.error('[session] prune failed:', err.message);
        }
      }, 60 * 60 * 1000);
      if (this.timer.unref) this.timer.unref();
    }

    get(sid, callback) {
      try {
        const row = selectStmt.get(sid);
        if (!row) return callback(null, null);

        if (row.expires_at <= Date.now()) {
          deleteStmt.run(sid);
          return callback(null, null);
        }
        callback(null, JSON.parse(row.data));
      } catch (err) {
        callback(err);
      }
    }

    set(sid, sess, callback) {
      try {
        upsertStmt.run(sid, JSON.stringify(sess), expiryFor(sess));
        callback(null);
      } catch (err) {
        callback(err);
      }
    }

    destroy(sid, callback) {
      try {
        deleteStmt.run(sid);
        callback(null);
      } catch (err) {
        callback(err);
      }
    }

    touch(sid, sess, callback) {
      try {
        touchStmt.run(expiryFor(sess), sid);
        callback(null);
      } catch (err) {
        callback(err);
      }
    }

    length(callback) {
      try {
        callback(null, countStmt.get(Date.now()).n);
      } catch (err) {
        callback(err);
      }
    }

    clear(callback) {
      try {
        clearStmt.run();
        callback(null);
      } catch (err) {
        callback(err);
      }
    }
  }

  return new SqliteStore();
};
