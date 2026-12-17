'use strict';
// Cohorts: a saved subset of one population (a batch or a batch group). While any cohort exists exactly one is active, and
// every read of patient data is limited to it (custom-views.js buildScope).
// The table is private (closed to the read-only role), so it is read and written with the app's own connection.
// Every population has a full cohort "<name>-cohort-full"; a population that is deleted takes its cohorts with it.
// Self-test: node cohort-store.js --selftest
const pop = require('./population');

// Named lite_cohorts: the full Analytics app has its own, different "cohorts" table, which may be in the same database.
// A table Lite made earlier under the old name (it has is_full) is renamed, so its cohorts are kept.
const TABLE_SQL = `DO $$ BEGIN
  IF to_regclass('public.lite_cohorts') IS NULL AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'cohorts' AND column_name = 'is_full') THEN
    ALTER TABLE public.cohorts RENAME TO lite_cohorts;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS lite_cohorts (
  id bigserial PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  criteria_sql text NOT NULL DEFAULT '',
  population_scope text NOT NULL,
  is_full boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cohorts_name_uniq ON lite_cohorts (lower(name));
CREATE UNIQUE INDEX IF NOT EXISTS cohorts_full_uniq ON lite_cohorts (population_scope) WHERE is_full;
CREATE UNIQUE INDEX IF NOT EXISTS cohorts_one_active ON lite_cohorts (is_active) WHERE is_active;`;

let pool = null;
const init = p => { pool = p; };

// The populations that exist: every batch, and every batch group of two or more (as in the Population / batch picker)
function populations(batches) {
  const out = batches.map(s => ({ scope: 'batch:' + s, name: s + '-cohort-full' }));
  for (const base of [...new Set(batches.map(pop.baseOf))]) {
    if (pop.suffixes('group:' + base, batches).length < 2) continue;
    out.push({ scope: 'group:' + base, name: base + (batches.includes(base) ? '-group' : '') + '-cohort-full' });
  }
  return out;
}

// Which stored cohorts have no population any more
function lost(rows, batches) {
  const full = new Set(populations(batches).map(p => p.scope));
  return rows.filter(r => r.is_full ? !full.has(r.population_scope) : !pop.exists(r.population_scope, batches)).map(r => r.id);
}

// While cohorts exist, one is active: the full cohort of `scope` when given, else the newest full cohort.
async function keepOneActive(db, scope = null) {
  await db.query(`UPDATE lite_cohorts SET is_active = true WHERE id = (SELECT id FROM lite_cohorts
      ORDER BY (is_full AND population_scope = $1) IS TRUE DESC, is_full DESC, id DESC LIMIT 1)
    AND NOT EXISTS (SELECT 1 FROM lite_cohorts WHERE is_active)`, [scope]);
}

// db may be a client inside a transaction (batch delete). batches = the batch names that exist
async function prune(db, batches) {
  const rows = (await db.query('SELECT id, is_full, population_scope FROM lite_cohorts')).rows;
  const ids = lost(rows, batches);
  if (ids.length) await db.query('DELETE FROM lite_cohorts WHERE id = ANY($1::bigint[])', [ids]);
  await keepOneActive(db);
  return ids.length;
}

// Removes cohorts of populations that are gone and adds the missing full cohorts
async function sync(db, batches) {
  await prune(db, batches);
  for (const p of populations(batches)) {
    // ON CONFLICT DO NOTHING covers both "already there" and a person's own cohort holding that name
    await db.query(`INSERT INTO lite_cohorts (name, description, population_scope, is_full) VALUES ($1, 'All patients of the population', $2, true)
      ON CONFLICT DO NOTHING`, [p.name, p.scope]);
  }
  // 23505: another request activated one at the same moment, which is all that is wanted
  try { await keepOneActive(db); } catch (e) { if (e.code !== '23505') throw e; }
}

// The active cohort, or null. An error is passed on: a query must never silently run on more patients than asked for.
async function active() {
  if (!pool) return null;
  return (await pool.query('SELECT id, name, criteria_sql, population_scope FROM lite_cohorts WHERE is_active')).rows[0] || null;
}

module.exports = { TABLE_SQL, init, populations, lost, keepOneActive, prune, sync, active };

module.exports.selftest = () => {
  const assert = require('assert');
  assert.deepStrictEqual(populations(['a_1', 'a_2', 'b']).map(p => p.name), ['a_1-cohort-full', 'a_2-cohort-full', 'b-cohort-full', 'a-cohort-full']);
  assert.ok(populations(['a', 'a_1']).some(p => p.name === 'a-group-cohort-full'));
  const rows = [{ id: 1, is_full: true, population_scope: 'group:a' }, { id: 2, is_full: false, population_scope: 'group:a' },
    { id: 3, is_full: false, population_scope: 'batch:a_2' }, { id: 4, is_full: true, population_scope: 'batch:a_1' }];
  assert.deepStrictEqual(lost(rows, ['a_1']), [1, 3]);      // one batch left: the group's full cohort goes, a person's group cohort stays
  assert.deepStrictEqual(lost(rows, []), [1, 2, 3, 4]);
  console.log('cohort-store.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
