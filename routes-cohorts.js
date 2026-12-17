'use strict';
// Cohort routes. Reading is open to anyone signed in; creating, changing, activating and deleting need an administrator (auth.js).
//   GET    /api/cohorts                  -> { cohorts, populations }
//   POST   /api/cohorts                  { name, population, description?, criteria }   the new cohort becomes the active one
//   PUT    /api/cohorts/:id              same body
//   POST   /api/cohorts/:id/activate  |  /api/cohorts/:id/deactivate
//   DELETE /api/cohorts/:id
// While any cohort exists one is active. Full cohorts cannot be changed, deleted or deactivated.
const pop = require('./population');
const store = require('./cohort-store');
const { checkCohortCriteria } = require('./sql-guard');
const { verifyReadOnly } = require('./readonly');
const { listTables, buildScope } = require('./custom-views');

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const idOf = v => { if (!/^\d{1,18}$/.test(v)) throw bad('Unknown cohort.', 404); return v; };
const FULL = 'A full cohort always holds the whole population: it cannot be changed or deleted.';

function register(app, readPoolOrGetter, pool) {
  const getPool = typeof readPoolOrGetter === 'function' ? readPoolOrGetter : () => readPoolOrGetter;
  store.init(pool);
  async function readOnly(work) {
    const client = await (await verifyReadOnly(getPool())).connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL statement_timeout = 60000');
      return await work(client);
    } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
  }
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await work(req)) }); }
    catch (e) {
      const dup = e.code === '23505';
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));   // never the criteria
      res.status(dup ? 409 : e.status || 500).json({ success: false, error: dup ? 'A cohort with that name already exists.' : e.status ? e.message : what + ' failed' });
    }
  });
  // Patients the cohort holds now; runs the criteria on the read-only connection
  const count = cohort => readOnly(async c => (await buildScope(c, null, null, cohort)).patients);
  const get = async id => {
    const r = (await pool.query('SELECT * FROM lite_cohorts WHERE id = $1', [idOf(id)])).rows[0];
    if (!r) throw bad('Unknown cohort.', 404);
    return r;
  };

  // Body -> checked values. The criteria are run once, so a cohort that cannot work is never stored.
  async function read(body) {
    const b = body || {}, name = text(b.name, 100), key = pop.toKey(String(b.population || ''));
    if (!name) throw bad('Give the cohort a name.');
    if (!key) throw bad('Select a population.');
    const c = checkCohortCriteria(b.criteria);
    if (!c.ok) throw bad(c.error);
    const { batches } = await listTables(pool);
    if (!pop.exists(key, batches)) throw bad('That population was not found.', 404);
    const row = { name, description: text(b.description, 500), criteria_sql: c.sql, population_scope: key };
    try { row.patients = await count(row); }
    catch (e) { throw e.status ? e : bad('The query could not run: ' + String(e.message).slice(0, 300)); }
    return row;
  }

  // One cohort active at a time
  async function activate(id) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE lite_cohorts SET is_active = false WHERE is_active');
      const r = await client.query('UPDATE lite_cohorts SET is_active = true WHERE id = $1', [idOf(id)]);
      if (!r.rowCount) throw bad('Unknown cohort.', 404);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  }

  route('get', '/api/cohorts', 'Listing cohorts', async () => {
    const { batches } = await listTables(pool);
    await store.sync(pool, batches);
    const rows = (await pool.query('SELECT * FROM lite_cohorts ORDER BY population_scope, is_full DESC, lower(name)')).rows;
    const cohorts = [];
    for (const r of rows) {
      let patients = null, error = null;
      try { patients = await count(r); } catch (e) { error = String(e.message).slice(0, 200); }
      cohorts.push({ id: String(r.id), name: r.name, description: r.description, criteria: r.criteria_sql, population: r.population_scope,
        option: pop.toOption(r.population_scope), isFull: r.is_full, isActive: r.is_active, patients, error });
    }
    return { cohorts, populations: store.populations(batches).map(p => ({ key: p.scope, label: p.scope.replace(/^batch:/, '').replace(/^group:/, 'group ') })) };
  });

  route('post', '/api/cohorts', 'Creating the cohort', async req => {
    const v = await read(req.body);
    const r = await pool.query('INSERT INTO lite_cohorts (name, description, criteria_sql, population_scope, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [v.name, v.description, v.criteria_sql, v.population_scope, req.user ? String(req.user.id) : null]);
    await activate(String(r.rows[0].id));
    return { id: String(r.rows[0].id), patients: v.patients };
  });

  route('put', '/api/cohorts/:id', 'Saving the cohort', async req => {
    const old = await get(req.params.id);
    if (old.is_full) throw bad(FULL);
    const v = await read(req.body);
    await pool.query('UPDATE lite_cohorts SET name = $1, description = $2, criteria_sql = $3, population_scope = $4, updated_at = now() WHERE id = $5',
      [v.name, v.description, v.criteria_sql, v.population_scope, old.id]);
    return { id: String(old.id), patients: v.patients };
  });

  route('post', '/api/cohorts/:id/activate', 'Activating the cohort', async req => { await activate(req.params.id); return {}; });
  // One cohort stays active: turning one off (or deleting the active one) goes back to the full cohort of its population
  async function removeOrDeactivate(old, remove) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(remove ? 'DELETE FROM lite_cohorts WHERE id = $1' : 'UPDATE lite_cohorts SET is_active = false WHERE id = $1', [old.id]);
      await store.keepOneActive(client, old.population_scope);
      await client.query('COMMIT');
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; } finally { client.release(); }
  }
  route('post', '/api/cohorts/:id/deactivate', 'Deactivating the cohort', async req => {
    const old = await get(req.params.id);
    if (old.is_full) throw bad('One cohort is always active: activate another one instead.');
    await removeOrDeactivate(old, false);
    return {};
  });
  route('delete', '/api/cohorts/:id', 'Deleting the cohort', async req => {
    const old = await get(req.params.id);
    if (old.is_full) throw bad(FULL);
    await removeOrDeactivate(old, true);
    return {};
  });
}

module.exports = { register };
