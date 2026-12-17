'use strict';
// Analytics templates on hard data (T07a), end to end: starts server.js, imports hand-made records into two batches and
// checks every template against numbers known in advance. Needs an EMPTY PostgreSQL database used for nothing else:
//   TEST_DATABASE_URL=postgres://user:password@localhost:5432/cio_test node test-templates-hard.js
const assert = require('assert');
const { spawn } = require('child_process');
const { Client } = require('pg');

const URL_ = process.env.TEST_DATABASE_URL, PORT = process.env.TEST_PORT || '3098';
if (!URL_) { console.error('Set TEST_DATABASE_URL to an empty database.'); process.exit(1); }
const BASE = `http://localhost:${PORT}`, AUTH = { email: 'test@example.org', password: 'hard-data-test-1' }, IMPORT = 'hard-data-import';

// ---- the data -----------------------------------------------------------------------------------------------------
const SNOMED = 'http://snomed.info/sct', ICD = 'http://hl7.org/fhir/sid/icd-10', LOINC = 'http://loinc.org';
const MANY = 600, MONTHS = 1100;
const entries = [];
const add = r => entries.push({ resource: r });
const code = (system, c) => ({ coding: [{ system, code: c, display: `Name ${c}` }] });
const subject = p => ({ reference: `Patient/${p}` });
for (let i = 1; i <= MANY; i++) add({ resourceType: 'Patient', id: `p${i}`, gender: i % 2 ? 'female' : 'male', ...(i === 3 ? {} : { birthDate: i === 8 ? '2090-01-01' : '1970-01-01' }) });   // none, and one in the future
const dx = (id, p, system, c, onset) => add({ resourceType: 'Condition', id, subject: subject(p), code: code(system, c), ...(onset ? { onsetDateTime: onset } : {}) });
for (let i = 1; i <= MANY; i++) dx(`d${i}`, `p${i}`, SNOMED, 'all', '2020-01-01');
dx('s1', 'p1', SNOMED, 'X', '2020-01-01'); dx('i1', 'p2', ICD, 'X');   // one code in two systems, one without a date
const ob = (id, p, c, value, unit, date, extra) => add({ resourceType: 'Observation', id, status: 'final', subject: subject(p), code: code(LOINC, c),
  ...(typeof value === 'number' ? { valueQuantity: { value, unit } } : { valueString: value }), ...(date ? { effectiveDateTime: date } : {}), ...extra });
ob('g1', 'p1', '2339-0', 100, 'mg/dL', '2025-01-10'); ob('g2', 'p2', '2339-0', 200, 'mg/dL', '2025-02-10');
ob('g3', 'p4', '2339-0', 5.5, 'mmol/L', '2025-01-10');                       // another unit: never mixed in
ob('g4', 'p5', '2339-0', 'high', null, '2025-01-10');                         // a word, not a number
ob('g5', 'p6', '2339-0', -5, 'mg/dL');                                        // impossible value, no date
ob('g6', 'p1', '2339-0', 999, 'mg/dL', '2025-02-30');                      // no such day: the import skips the record
for (let i = 0; i < MONTHS; i++) ob(`m${i}`, 'p7', 'long', 1, 'u', `${1930 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-15`);
const BUNDLE = { resourceType: 'Bundle', type: 'collection', entry: entries };

// ---- running ------------------------------------------------------------------------------------------------------
let cookie = '';
async function call(path, body) {
  const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie, 'x-import-password': IMPORT }, body: body && JSON.stringify(body) });
  if (path === '/api/auth/login') cookie = String(r.headers.get('set-cookie')).split(';')[0];
  const out = await r.json();
  assert.ok(out.success !== false, `${path}: ${out.error}`);
  return out;
}
const run = (id, parameters = {}, batch = 'batch:hardone') => call('/api/templates/run',
  { drilldown: true, spec: { spec_version: '1.0', template_id: id, template_version: 1, parameters, scope: { batch_id: batch } } });
const test = (system, c) => ({ domain: 'observation', system, code: c });
const diag = (system, c) => ({ domain: 'diagnosis', system, code: c });
const sum = (rows, col) => rows.reduce((n, r) => n + Number(r[col]), 0);
const find = (rows, want) => rows.find(r => Object.entries(want).every(([k, v]) => r[k] === v)) || {};

async function checks() {
  // every template runs on one batch and on both, and the repeated records change nothing
  const glucose = { measure: test(LOINC, '2339-0'), unit: 'mg/dL' };
  const params = { 'patients-with-diagnosis': { diagnosis: diag(SNOMED, 'X') }, 'patients-with-two-diagnoses': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(SNOMED, 'all') },
    'co-occurring-diagnoses': { diagnosis: diag(SNOMED, 'X') }, 'cohort-a-vs-b': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(ICD, 'X') },
    'test-value-distribution': glucose, 'test-mean-median': glucose, 'test-trend': glucose, 'abnormal-results': glucose };
  const { DEFINITIONS } = require('./routes-templates');
  const both = {}, failed = [];
  for (const d of DEFINITIONS) {
    try {
      const one = await run(d.id, params[d.id]), two = await run(d.id, params[d.id], '');
      assert.deepStrictEqual(two.rows, one.rows, 'repeated records changed the result');
      both[d.id] = two;
    } catch (e) { failed.push(`${d.id}: ${e.message.split('\n')[0]}`); }
  }
  assert.deepStrictEqual(failed, []);

  // empty domains
  const status = Object.fromEntries((await call('/api/templates?batchId=batch:hardone')).templates.map(t => [t.id, t.status]));
  for (const id of ['allergy-distribution', 'immunization-frequency', 'payer-distribution', 'claim-amounts']) assert.strictEqual(status[id], 'unavailable', id);
  for (const id of ['allergy-distribution', 'immunization-frequency', 'claims-use', 'claim-amounts']) assert.strictEqual(both[id].rows.length, 0, id);
  assert.strictEqual(find(both['payer-distribution'].rows, { payer_type: 'no coverage record' }).patients, MANY);

  // two code systems stay two diagnoses
  const freq = both['diagnosis-frequency'].rows.filter(r => r.code === 'X');
  assert.deepStrictEqual(freq.map(r => [r.system, r.patients]).sort(), [[ICD, 1], [SNOMED, 1]]);
  assert.strictEqual(sum(both['patients-with-diagnosis'].rows, 'patients') >= 1, true);
  assert.ok(both['diagnosis-frequency'].warnings.some(w => /under 5/.test(w)), 'small group warning');

  // mixed units, a word and a negative value: only mg/dL numbers are used (100, 200, -5)
  assert.strictEqual(sum(both['test-value-distribution'].rows, 'tests'), 3);
  assert.strictEqual(sum(both['test-mean-median'].rows, 'tests'), 3);
  assert.strictEqual(sum(both['abnormal-results'].rows, 'results'), 3);

  // missing dates and birth dates
  assert.strictEqual(sum(both['test-trend'].rows, 'tests'), 2);
  const missing = both['missing-fields'].rows;
  assert.strictEqual(find(missing, { resource: 'diagnosis', field: 'onset date', status: 'missing' }).records, 1);
  assert.strictEqual(find(missing, { resource: 'observation', field: 'result date', status: 'missing' }).records, 1);
  assert.strictEqual(find(missing, { resource: 'observation', field: 'numeric value', status: 'missing' }).records, 1);
  assert.strictEqual(find(missing, { resource: 'patient', field: 'birth date', status: 'missing' }).records, 1);
  assert.strictEqual(find(both['age-distribution'].rows, { age_band: 'unknown' }).patients, 2);
  assert.ok(both['age-distribution'].rows.every(r => !String(r.age_band).startsWith('-')), 'no negative ages');

  // large results: the table is cut at 1000 rows and the case ids at 500, and both say so
  const long = await run('test-trend', { measure: test(LOINC, 'long'), unit: 'u', period: { kind: 'absolute', from: '1900-01-01', to: '2026-12-31' } });
  assert.deepStrictEqual([long.rows.length, long.truncated], [1000, true]);
  // population by diagnosis (C02): the chosen code AND system; the same code in another system is another diagnosis; one
  // batch and all batches (the same records twice) give the same patients
  const runDx = (id, concept, parameters = {}, batch = 'batch:hardone') => call('/api/templates/run', { drilldown: true, spec: { spec_version: '1.0', template_id: id, template_version: 1,
    parameters, population: { cohort_type: 'diagnosis', concept }, scope: { batch_id: batch } } });
  const pc = async (c, batch) => (await runDx('patient-count', c, {}, batch)).rows[0].patients;
  assert.deepStrictEqual([await pc(diag(SNOMED, 'X')), await pc(diag(ICD, 'X')), await pc(diag(SNOMED, 'all')), await pc(diag(SNOMED, 'nothing'))], [1, 1, MANY, 0]);
  assert.deepStrictEqual([await pc(diag(SNOMED, 'X'), ''), await pc(diag(SNOMED, 'all'), '')], [1, MANY]);
  const dxGlucose = await runDx('test-mean-median', diag(SNOMED, 'X'), { measure: test(LOINC, '2339-0'), unit: 'mg/dL', group_by: 'gender' });
  assert.strictEqual(sum(dxGlucose.rows, 'tests'), 1, 'only the glucose result of the one patient with diagnosis X');
  const dxIcd = await runDx('test-mean-median', diag(ICD, 'X'), { measure: test(LOINC, '2339-0'), unit: 'mg/dL', group_by: 'gender' });
  assert.strictEqual(sum(dxIcd.rows, 'tests'), 1);
  assert.strictEqual((await runDx('patient-count', diag(SNOMED, 'X'), { gender: ['male'] })).rows[0].patients, 0, 'the filters still apply (p1 is female)');
  assert.deepStrictEqual((await runDx('patient-count', diag(SNOMED, 'X'))).drilldown.rows[0].ids, ['p1'], 'drill-down lists the patient');
  assert.ok((await runDx('patient-count', diag(SNOMED, 'X'))).english.startsWith('How many patients with code X are there?'));
  const count = await run('patient-count');
  assert.strictEqual(count.rows[0].patients, MANY);
  assert.strictEqual(count.drilldown.rows[0].ids.length, count.drilldown.cap);
  assert.ok(JSON.stringify(count.drilldown).includes('"truncated":true'), 'drill-down says it was cut');
}

(async () => {
  const db = new Client({ connectionString: URL_ });
  await db.connect();
  const used = await db.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public'");
  await db.end();
  if (used.rows[0].n) throw new Error('The test database is not empty: nothing was changed.');
  const server = spawn(process.execPath, ['server.js'], { cwd: __dirname, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...process.env, PORT, DATABASE_URL: URL_, DATABASE_READONLY_URL: '', ADMIN_EMAIL: AUTH.email, ADMIN_PASSWORD: AUTH.password, IMPORT_PASSWORD: IMPORT } });
  let log = ''; server.stderr.on('data', d => { log += d; });
  try {
    for (let i = 0; ; i++) { try { await fetch(BASE + '/login'); break; } catch (e) { if (i > 50) throw new Error('The server did not start. ' + log); await new Promise(r => setTimeout(r, 200)); } }
    await call('/api/auth/login', AUTH);
    await call('/api/init-schema', {});
    for (const batchId of ['hardone', 'hardtwo']) await call('/api/import-fhir', { batchId, bundle: BUNDLE });
    await checks();
    console.log('test-templates-hard.js: all checks passed');
  } catch (e) { console.error(log.slice(-1500)); throw e; } finally { server.kill(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
