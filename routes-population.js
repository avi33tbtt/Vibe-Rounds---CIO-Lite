'use strict';
// Population / batch routes: what is in the database (batches and batch groups, with record counts) and the details of one population.
// Taken from VibeRounds-Clinical-Analytics-App (server.js /api/db-overview and population-details, population.js).
// An active cohort limits the details; deleting batches deletes their cohorts. A population is one batch, a batch group (name, name_1, name_2 ...) or everything.
// Reading runs in a read-only transaction on the verified read-only connection. Deleting uses the main connection and
// is gated before it gets here: administrator (auth.js) and import password (routes-import.js).
const pop = require('./population');
const { verifyReadOnly } = require('./readonly');
const { listTables, buildScope } = require('./custom-views');
const cohorts = require('./cohort-store');

const bad = (msg, status) => Object.assign(new Error(msg), { status });
const TYPES = { patient: 'Patients', encounter: 'Encounters', observation: 'Observations', diagnosis: 'Conditions', procedure: 'Procedures',
  immunization: 'Immunizations', medication: 'Medications', allergy: 'Allergies', coverage: 'Coverage', eob: 'Claims' };
const DETAIL_TYPES = { encounters: 'encounter', observations: 'observation', conditions: 'diagnosis', procedures: 'procedure', immunizations: 'immunization',
  medications: 'medication', allergies: 'allergy', coverages: 'coverage', claims: 'eob' };
const int = v => parseInt(v, 10) || 0;

// -> { batches: [{ batchId, overview }], groups: [{ baseName, batches, overview }], totals }
async function overview(db) {
  const { names, batches } = await listTables(db);
  const counts = {};
  for (const s of batches) {
    const o = counts[s] = {};
    for (const [t, label] of Object.entries(TYPES)) {
      const name = `fhir_${t}_${s}`;   // s is [a-z0-9_] only (listTables)
      o[label] = names.has(name) ? int((await db.query(`SELECT count(*) AS n FROM ${name}`)).rows[0].n) : 0;
    }
  }
  const sum = list => Object.values(TYPES).reduce((o, label) => (o[label] = list.reduce((n, s) => n + counts[s][label], 0), o), {});
  const groups = [...new Set(batches.map(pop.baseOf))].sort().map(baseName => {
    const members = batches.filter(s => pop.baseOf(s) === baseName);
    return { baseName, batches: members, overview: sum(members) };
  });
  return { batches: batches.map(s => ({ batchId: s, overview: counts[s] })), groups, totals: sum(batches) };
}

// key = '' (everything), 'group:<base>' or 'batch:<suffix>' (a bare suffix is a batch)
async function details(db, key) {
  const { names, batches } = await listTables(db);
  const cohort = await cohorts.active();   // the cohort's population wins over the one asked for
  const wanted = cohort ? cohort.population_scope : key;
  const k = wanted ? pop.toKey(wanted) : null;
  if (wanted && !k) throw bad('That population name is not valid.', 400);
  const suffixes = k ? pop.suffixes(k, batches) : batches;
  if (!suffixes.length) throw bad(k ? 'That population was not found.' : 'No imported data found. Import a batch or generate synthetic data first.', 404);

  // One row per patient_id even when the same id sits in several batches (the same rule as the Analytics scope)
  const src = cohort
    ? `(${(await buildScope(db, k, null, cohort)).with} SELECT patient_id, gender, birth_date, pj AS json_content FROM p) AS patients`
    : `(SELECT DISTINCT ON (patient_id) patient_id, gender, birth_date, json_content FROM (${
      suffixes.map(s => `SELECT patient_id, gender, birth_date, json_content FROM fhir_patient_${s}`).join(' UNION ALL ')}) pu ORDER BY patient_id) AS patients`;
  const one = async sql => (await db.query(sql)).rows;
  const total = int((await one(`SELECT count(*) AS n FROM ${src}`))[0].n);
  const gender = (await one(`SELECT COALESCE(gender, 'Unknown') AS value, count(*) AS count FROM ${src} GROUP BY 1 ORDER BY 2 DESC, 1`)).map(r => ({ value: r.value, count: int(r.count) }));
  const a = (await one(`SELECT count(birth_date) AS with_dob, min(birth_date) AS oldest_dob, max(birth_date) AS youngest_dob,
    round(avg(extract(year FROM age(birth_date)))::numeric, 1) AS avg_age, percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(year FROM age(birth_date))) AS median_age FROM ${src}`))[0];
  const race = int((await one(`SELECT count(*) AS n FROM ${src} WHERE jsonb_path_exists(json_content, '$.extension[*] ? (@.url == "http://hl7.org/fhir/us/core/StructureDefinition/us-core-race")')`))[0].n);

  const inPop = `patient_id IN (SELECT patient_id FROM ${src})`;
  const union = (type, col) => suffixes.filter(s => names.has(`fhir_${type}_${s}`)).map(s => `SELECT ${col} FROM fhir_${type}_${s} WHERE ${inPop}`).join(' UNION ALL ');
  const counts = {};
  for (const [label, t] of Object.entries(DETAIL_TYPES)) {
    const u = union(t, 'patient_id');
    if (!u) { counts[label] = { records: 0, patients: 0 }; continue; }
    const r = (await one(`SELECT count(*) AS records, count(DISTINCT patient_id) AS patients FROM (${u}) AS u`))[0];
    counts[label] = { records: int(r.records), patients: int(r.patients) };
  }
  const top = async type => {
    const u = union(type, 'code');
    if (!u) return [];
    return (await one(`SELECT code, count(*) AS count FROM (${u}) AS u GROUP BY code ORDER BY count DESC, code LIMIT 10`)).map(r => ({ code: r.code, count: int(r.count) }));
  };
  return {
    population: k || '', ...(cohort ? { cohort: cohort.name } : {}), total_patients: total, source_batches: suffixes, gender,
    age: { with_birth_date: int(a.with_dob), missing_birth_date: total - int(a.with_dob), oldest_dob: a.oldest_dob, youngest_dob: a.youngest_dob, avg_age: a.avg_age, median_age: a.median_age },
    race_data_patients: race, counts, top_conditions: await top('diagnosis'), top_observations: await top('observation'),
  };
}

const BATCH_TABLES = [...Object.keys(TYPES), 'organization'];

// kind = 'batch' | 'group'. The name must be exactly a stored one, so a near miss never deletes something else.
// Drops the batch tables in one transaction. -> the deleted batch names
async function remove(pool, kind, name) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { batches } = await listTables(client);
    const members = /^[a-z0-9_]+$/.test(name) ? pop.suffixes(`${kind}:${name}`, batches) : [];
    if (!members.length) throw bad(kind === 'group' ? 'Batch group not found.' : 'Batch not found.', 404);
    for (const s of members) {   // s is [a-z0-9_] only (listTables)
      for (const t of BATCH_TABLES) await client.query(`DROP TABLE IF EXISTS fhir_${t}_${s}`);
    }
    await cohorts.prune(client, batches.filter(s => !members.includes(s)));   // the deleted population's cohorts go with it
    await client.query('COMMIT');
    return members;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

// readPool is a pool, or a function returning it (the pool may be made after start-up)
function register(app, readPoolOrGetter, pool) {
  const getPool = typeof readPoolOrGetter === 'function' ? readPoolOrGetter : () => readPoolOrGetter;
  async function readOnly(work) {
    const client = await (await verifyReadOnly(getPool())).connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL statement_timeout = 60000');
      return await work(client);
    } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
  }
  const route = (path, what, work) => app.get(path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await readOnly(c => work(c, req))) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  route('/api/population/overview', 'Database overview', c => overview(c));
  const del = (path, kind) => app.delete(path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, deleted: await remove(pool, kind, req.params.name) }); }
    catch (e) {
      console.error('Delete failed:', e.status ? e.message : (e.code || 'error') + ' ' + e.message);
      // Only administrators with the import password get here, so the database's reason is shown
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'Delete failed: ' + String(e.message).slice(0, 200) });
    }
  });
  del('/api/batches/:name', 'batch');
  del('/api/batch-groups/:name', 'group');
  // ?population=group:<base> | batch:<suffix> | (empty: every batch)
  route('/api/population/details', 'Population details', (c, req) => details(c, typeof req.query.population === 'string' ? req.query.population : ''));
}

module.exports = { register, overview, details, remove };
