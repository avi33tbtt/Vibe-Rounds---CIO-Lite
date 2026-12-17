'use strict';
// Saved sessions: a signed-in person keeps the whole Output section (every run's table, query and values) under a name
// and opens it again later. Each person sees only their own. The table is private: closed to the read-only role.
// Only what Output already shows is kept: result tables, queries and template specifications. Case IDs from drill-down
// are never part of a session (they stay in the browser).
//
//   GET    /api/sessions      -> { sessions: [{ id, name, runCount, population, createdAt, updatedAt }] }   (no payloads)
//   GET    /api/sessions/:id  -> { session: { id, name, payload, createdAt, updatedAt } }
//   POST   /api/sessions      { name, payload } -> { session }
//   PUT    /api/sessions/:id  { name?, payload? } -> { session }
//   DELETE /api/sessions/:id
//   payload: { format: 'cio-lite-output', version: 1, runs: [...] }  (the same runs as "Download output JSON")
//
// Self-test: node routes-sessions.js --selftest
const assert = require('assert');

const MAX_PER_USER = 50, MAX_NAME = 80, MAX_RUNS = 500, FORMAT = 'cio-lite-output';
// SESSION_MAX_BYTES, default 20mb; never above 24mb, which is what the request parser in http.js allows (25mb)
const maxBytes = (env = process.env) => {
  const m = /^(\d+)\s*(kb|mb)?$/i.exec(String(env.SESSION_MAX_BYTES || '20mb').trim());
  return Math.min(m ? Number(m[1]) * (/mb/i.test(m[2] || '') ? 1048576 : /kb/i.test(m[2] || '') ? 1024 : 1) : 20 * 1048576, 24 * 1048576);
};
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

const TABLE_SQL = `CREATE TABLE IF NOT EXISTS saved_sessions (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL,
  name text NOT NULL,
  run_count integer NOT NULL DEFAULT 0,
  population text NOT NULL DEFAULT '',
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_sessions_user_idx ON saved_sessions (user_id, updated_at DESC);`;

const cleanName = v => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME);

// A payload is an object holding Output runs. It is checked for shape and size; nothing in it is ever run
function checkPayload(p, limit = maxBytes()) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || p.format !== FORMAT || !Array.isArray(p.runs)) throw bad('A session holds the runs of the Output section.');
  if (!p.runs.length) throw bad('There is nothing to save: the Output section is empty.');
  if (p.runs.length > MAX_RUNS) throw bad(`A session keeps at most ${MAX_RUNS} runs.`);
  if (p.runs.some(r => !r || typeof r !== 'object' || Array.isArray(r) || !Array.isArray(r.columns) || !Array.isArray(r.rows))) throw bad('A run in the session has no table.');
  if (p.runs.some(r => 'drill' in r || 'drilldown' in r || 'case_ids' in r)) throw bad('Case IDs are not kept in a session.');
  const json = JSON.stringify({ format: FORMAT, version: 1, saved_at: p.saved_at, runs: p.runs });
  if (json.length > limit) throw bad(`This session is too large to save (limit ${Math.round(limit / 1048576)} MB). Remove some runs and try again.`);
  const first = p.runs[0], population = String(first.population || '').slice(0, 300);
  return { json, runCount: p.runs.length, population };
}

const view = r => ({ id: String(r.id), name: r.name, runCount: r.run_count, population: r.population, createdAt: r.created_at, updatedAt: r.updated_at });

function register(app, pool) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      res.json({ success: true, ...(await work(String(req.user.id), req)) });
    } catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));   // never the session content
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  const idOf = req => { if (!/^\d{1,18}$/.test(req.params.id)) throw bad('Unknown session.', 404); return req.params.id; };
  const COLS = 'id, name, run_count, population, created_at, updated_at';

  route('get', '/api/sessions', 'Listing sessions', async uid => {
    const r = await pool.query(`SELECT ${COLS} FROM saved_sessions WHERE user_id = $1 ORDER BY updated_at DESC, id DESC`, [uid]);
    return { sessions: r.rows.map(view) };
  });

  route('get', '/api/sessions/:id', 'Opening the session', async (uid, req) => {
    const r = await pool.query(`SELECT ${COLS}, payload FROM saved_sessions WHERE id = $1 AND user_id = $2`, [idOf(req), uid]);
    if (!r.rows[0]) throw bad('Unknown session.', 404);
    return { session: { ...view(r.rows[0]), payload: r.rows[0].payload } };
  });

  // Same name (any capitals) as one of yours: refused unless the body says replace: true, which updates that session
  route('post', '/api/sessions', 'Saving the session', async (uid, req) => {
    const b = req.body || {}, name = cleanName(b.name) || 'Session ' + new Date().toISOString().slice(0, 16).replace('T', ' ');
    const c = checkPayload(b.payload);
    const same = (await pool.query('SELECT id FROM saved_sessions WHERE user_id = $1 AND lower(name) = lower($2) LIMIT 1', [uid, name])).rows[0];
    if (same) {
      if (b.replace !== true) throw bad(`A session named "${name}" already exists.`, 409);
      const r = await pool.query(`UPDATE saved_sessions SET payload = $1::jsonb, run_count = $2, population = $3, updated_at = now() WHERE id = $4 AND user_id = $5 RETURNING ${COLS}`, [c.json, c.runCount, c.population, same.id, uid]);
      return { session: view(r.rows[0]), replaced: true };
    }
    const n = (await pool.query('SELECT count(*)::int AS n FROM saved_sessions WHERE user_id = $1', [uid])).rows[0].n;
    if (n >= MAX_PER_USER) throw bad(`You can keep ${MAX_PER_USER} sessions: delete some first.`);
    const r = await pool.query(`INSERT INTO saved_sessions (user_id, name, run_count, population, payload) VALUES ($1, $2, $3, $4, $5::jsonb) RETURNING ${COLS}`, [uid, name, c.runCount, c.population, c.json]);
    return { session: view(r.rows[0]), replaced: false };
  });

  route('put', '/api/sessions/:id', 'Updating the session', async (uid, req) => {
    const b = req.body || {}, id = idOf(req), sets = [], vals = [id, uid];
    if (b.name !== undefined) {
      const name = cleanName(b.name);
      if (!name) throw bad('A session needs a name.');
      const dup = await pool.query('SELECT 1 FROM saved_sessions WHERE user_id = $1 AND lower(name) = lower($2) AND id <> $3', [uid, name, id]);
      if (dup.rows[0]) throw bad(`A session named "${name}" already exists.`, 409);
      vals.push(name); sets.push(`name = $${vals.length}`);
    }
    if (b.payload !== undefined) {
      const c = checkPayload(b.payload);
      vals.push(c.json); sets.push(`payload = $${vals.length}::jsonb`);
      vals.push(c.runCount); sets.push(`run_count = $${vals.length}`);
      vals.push(c.population); sets.push(`population = $${vals.length}`);
    }
    if (!sets.length) throw bad('Nothing to change.');
    const r = await pool.query(`UPDATE saved_sessions SET ${sets.join(', ')}, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING ${COLS}`, vals);
    if (!r.rows[0]) throw bad('Unknown session.', 404);
    return { session: view(r.rows[0]) };
  });

  route('delete', '/api/sessions/:id', 'Deleting the session', async (uid, req) => {
    const r = await pool.query('DELETE FROM saved_sessions WHERE id = $1 AND user_id = $2', [idOf(req), uid]);
    if (!r.rowCount) throw bad('Unknown session.', 404);
    return {};
  });
}

function selftest() {
  const run = { title: 'T', columns: ['a'], rows: [{ a: 1 }], population: 'batch1' };
  const ok = { format: FORMAT, version: 1, runs: [run] };
  assert.deepStrictEqual(checkPayload(ok), { json: JSON.stringify({ format: FORMAT, version: 1, saved_at: undefined, runs: [run] }), runCount: 1, population: 'batch1' });
  const fails = (p, re, limit) => assert.throws(() => checkPayload(p, limit), e => e.status === 400 && re.test(e.message));
  fails(null, /runs of the Output/);
  fails([], /runs of the Output/);
  fails({ format: 'other', runs: [run] }, /runs of the Output/);
  fails({ format: FORMAT, runs: [] }, /nothing to save/);
  fails({ format: FORMAT, runs: [{ columns: ['a'] }] }, /no table/);
  fails({ format: FORMAT, runs: [{ ...run, drill: { rows: [] } }] }, /Case IDs/);
  fails({ format: FORMAT, runs: Array(MAX_RUNS + 1).fill(run) }, /at most/);
  fails(ok, /too large/, 20);
  assert.strictEqual(cleanName('  a\nb  '), 'a b');
  assert.strictEqual(cleanName('x'.repeat(200)).length, MAX_NAME);
  assert.strictEqual(maxBytes({}), 20 * 1048576);
  assert.strictEqual(maxBytes({ SESSION_MAX_BYTES: '5mb' }), 5 * 1048576);
  assert.strictEqual(maxBytes({ SESSION_MAX_BYTES: 'x' }), 20 * 1048576);
  assert.strictEqual(maxBytes({ SESSION_MAX_BYTES: '900mb' }), 24 * 1048576);
  // routes: signed out is refused, and a stand-in pool is only reached by a signed-in person
  const routes = {}, app = new Proxy({}, { get: (_, m) => (path, fn) => { routes[m + ' ' + path] = fn; } });
  const calls = [];
  register(app, { query: async (sql, v) => { calls.push([sql, v]); return { rows: [], rowCount: 0 }; } });
  const send = async (key, req) => { const out = {}; await routes[key](req, { set() {}, json: j => { out.body = j; }, status(s) { out.status = s; return this; } }); out.json = out.body; return out; };
  return (async () => {
    let o = await send('get /api/sessions', {});
    assert.ok(o.status === 401 && !calls.length);   // signed out: the database is never reached
    o = await send('get /api/sessions/:id', { user: { id: 1 }, params: { id: 'x;drop' } });
    assert.ok(o.status === 404 && !calls.length);   // a bad id never reaches SQL
    o = await send('delete /api/sessions/:id', { user: { id: 1 }, params: { id: '5' } });
    assert.strictEqual(o.status, 404);
    o = await send('post /api/sessions', { user: { id: 1 }, body: { name: 'n', payload: { format: FORMAT, runs: [] } } });
    assert.strictEqual(o.status, 400);
    o = await send('put /api/sessions/:id', { user: { id: 1 }, params: { id: '5' }, body: {} });
    assert.strictEqual(o.status, 400);
    console.log('routes-sessions.js self-test: all checks passed');
  })();
}

module.exports = { register, TABLE_SQL, checkPayload, maxBytes, FORMAT, selftest };
if (require.main === module && process.argv.includes('--selftest')) selftest();
