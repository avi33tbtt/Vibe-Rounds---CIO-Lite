'use strict';
// Saved queries: a signed-in person keeps the queries they like (from Output or the editor) and loads them again later.
// Each person sees only their own. The table is private: closed to the read-only role like users and sessions.
const { checkQuery, MODES } = require('./sql-guard');

const MAX_PER_USER = 200, MAX_TITLE = 80;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS saved_queries (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  title text NOT NULL,
  mode text NOT NULL,
  sql text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_queries_user_idx ON saved_queries (user_id, created_at DESC);`;

const view = r => ({ id: String(r.id), title: r.title, mode: r.mode, sql: r.sql, savedAt: r.created_at });

function register(app, pool) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      res.json({ success: true, ...(await work(String(req.user.id), req)) });
    } catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));   // never the query text
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });

  route('get', '/api/saved-queries', 'Listing saved queries', async uid => {
    const r = await pool.query('SELECT id, title, mode, sql, created_at FROM saved_queries WHERE user_id = $1 ORDER BY created_at DESC, id DESC', [uid]);
    return { queries: r.rows.map(view) };
  });

  // Body { title, mode, sql }. The query is checked against its mode first: only a query that could run is kept.
  route('post', '/api/saved-queries', 'Saving the query', async (uid, req) => {
    const b = req.body || {}, mode = String(b.mode || '').toLowerCase();
    if (!MODES.includes(mode)) throw bad('mode must be one of ' + MODES.join(', '));
    const c = checkQuery(b.sql, mode);
    if (!c.ok) throw bad(c.error);
    const title = String(b.title || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_TITLE) || 'Saved query';
    const n = (await pool.query('SELECT count(*)::int AS n FROM saved_queries WHERE user_id = $1', [uid])).rows[0].n;
    if (n >= MAX_PER_USER) throw bad(`You can keep ${MAX_PER_USER} saved queries: delete some first.`);
    // the same query in the same mode is kept once
    const dup = await pool.query('SELECT id, title, mode, sql, created_at FROM saved_queries WHERE user_id = $1 AND mode = $2 AND sql = $3 LIMIT 1', [uid, mode, c.sql]);
    if (dup.rows[0]) return { query: view(dup.rows[0]), already: true };
    const r = await pool.query('INSERT INTO saved_queries (user_id, title, mode, sql) VALUES ($1, $2, $3, $4) RETURNING id, title, mode, sql, created_at', [uid, title, mode, c.sql]);
    return { query: view(r.rows[0]), already: false };
  });

  route('delete', '/api/saved-queries/:id', 'Deleting the saved query', async (uid, req) => {
    if (!/^\d{1,18}$/.test(req.params.id)) throw bad('Unknown saved query.', 404);
    const r = await pool.query('DELETE FROM saved_queries WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!r.rowCount) throw bad('Unknown saved query.', 404);
    return {};
  });
}

module.exports = { register, TABLE_SQL };
