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
// A small batch of its own for the time-of-day templates (C04): 6 patients with fever (SNOMED 386661006), temperatures LOINC 8310-5.
const TIME = []; const tAdd = r => TIME.push({ resource: r });
for (let i = 1; i <= 7; i++) tAdd({ resourceType: 'Patient', id: `t${i}`, gender: i % 2 ? 'female' : 'male', birthDate: '1980-01-01' });
for (let i = 1; i <= 6; i++) tAdd({ resourceType: 'Condition', id: `td${i}`, subject: subject(`t${i}`), code: code(SNOMED, '386661006'), onsetDateTime: '2025-03-01' });
let tn = 0; const temp = (p, when, value = 37) => tAdd({ resourceType: 'Observation', id: `tt${++tn}`, status: 'final', subject: subject(p), code: code(LOINC, '8310-5'), valueQuantity: { value, unit: 'Cel' }, effectiveDateTime: when });
temp('t1', '2025-03-01T00:00:00Z'); temp('t1', '2025-03-01T06:00:00Z'); temp('t1', '2025-03-01T14:00:00Z'); temp('t1', '2025-03-02T14:00:00Z');   // gaps 6, 8 and 24 hours
temp('t2', '2025-03-01T08:00:00Z');                                                                                                      // one reading
temp('t3', '2025-03-01'); temp('t3', '2025-03-02');                                                                                      // date only: left out
temp('t4', '2025-03-01T00:00:00Z'); temp('t4', '2025-03-01T05:00:00Z', 38.5);                                                           // gap 5 hours
temp('t5', '2024-01-01T00:00:00Z');                                                                                                      // old: outside a short period
tAdd({ resourceType: 'Observation', id: 'tt-other', status: 'final', subject: subject('t6'), code: code(LOINC, '9279-1'), valueQuantity: { value: 16, unit: '/min' }, effectiveDateTime: '2025-03-01T10:00:00Z' });
tAdd({ resourceType: 'Condition', id: 'td-other', subject: subject('t7'), code: code(SNOMED, 'other'), onsetDateTime: '2025-03-01' }); temp('t7', '2025-03-01T01:00:00Z'); temp('t7', '2025-03-01T02:00:00Z');   // another diagnosis
const TIMEBUNDLE = { resourceType: 'Bundle', type: 'collection', entry: TIME };

// Round 2 templates, batch hardpat: q1 has the diagnosis twice over (two dates), two medications, two encounters and a result
// that rises; q2 has a result that falls and a medication only BEFORE the diagnosis; q3 has nothing.
const PAT = []; const pAdd = r => PAT.push({ resource: r });
for (const q of ['q1', 'q2', 'q3']) pAdd({ resourceType: 'Patient', id: q, gender: 'female', birthDate: '1980-01-01' });
const pDx = (id, p, c, onset) => pAdd({ resourceType: 'Condition', id, subject: subject(p), code: code(SNOMED, c), onsetDateTime: onset });
pDx('qd1', 'q1', 'R', '2025-01-01'); pDx('qd2', 'q1', 'R', '2025-06-01'); pDx('qd3', 'q1', 'S', '2025-01-01'); pDx('qd4', 'q2', 'R', '2025-02-01');
const med = (id, p, c, when) => pAdd({ resourceType: 'MedicationRequest', id, status: 'active', intent: 'order', subject: subject(p), medicationCodeableConcept: code('http://www.nlm.nih.gov/research/umls/rxnorm', c), authoredOn: when });
med('qm1', 'q1', '111', '2025-01-11'); med('qm2', 'q1', '222', '2025-05-01'); med('qm3', 'q2', '111', '2024-01-01'); med('qm4', 'q1', '111', '2025-03-01');
for (const [id, date] of [['qe1', '2025-01-05'], ['qe2', '2025-02-05']]) pAdd({ resourceType: 'Encounter', id, status: 'finished', class: { code: 'AMB' }, subject: subject('q1'), period: { start: date } });
pAdd({ resourceType: 'Encounter', id: 'qe3', status: 'finished', class: { code: 'IMP' }, subject: subject('q2'), period: { start: '2025-03-01', end: '2025-03-04' } });
for (const [id, date] of [['qp1', '2025-01-05'], ['qp2', '2025-01-20']]) pAdd({ resourceType: 'Procedure', id, status: 'completed', subject: subject('q1'), code: code(SNOMED, 'proc'), performedDateTime: date });
for (const [id, p, value, date] of [['qo1', 'q1', 10, '2025-01-01'], ['qo2', 'q1', 14, '2025-03-01'], ['qo3', 'q2', 20, '2025-01-01'], ['qo4', 'q2', 18, '2025-03-01']])
  pAdd({ resourceType: 'Observation', id, status: 'final', subject: subject(p), code: code(LOINC, 'pat'), valueQuantity: { value, unit: 'u' }, effectiveDateTime: date });
const PATBUNDLE = { resourceType: 'Bundle', type: 'collection', entry: PAT };

// Comparison templates (P06), batch hardcmp. Group A = diagnosis CA: c1, c2. Group B = diagnosis CB: c3, c4. c5 has both (left out of
// both groups) and c6 neither. Test 'cmp' in u: A 10, 20; B 30, 50; c5 999 and c6 5 are in no group; c1 also has 7 in another unit.
const CMP = []; const cAdd = r => CMP.push({ resource: r });
for (let i = 1; i <= 6; i++) cAdd({ resourceType: 'Patient', id: `c${i}`, gender: i % 2 ? 'female' : 'male', birthDate: '1980-01-01' });
const cDx = (id, p, c) => cAdd({ resourceType: 'Condition', id, subject: subject(p), code: code(SNOMED, c), onsetDateTime: '2025-01-01' });
cDx('cd1', 'c1', 'CA'); cDx('cd2', 'c2', 'CA'); cDx('cd3', 'c3', 'CB'); cDx('cd4', 'c4', 'CB'); cDx('cd5', 'c5', 'CA'); cDx('cd6', 'c5', 'CB');
for (const [id, p, value, unit] of [['co1', 'c1', 10, 'u'], ['co2', 'c2', 20, 'u'], ['co3', 'c3', 30, 'u'], ['co4', 'c4', 50, 'u'], ['co5', 'c5', 999, 'u'], ['co6', 'c6', 5, 'u'], ['co7', 'c1', 7, 'other']])
  cAdd({ resourceType: 'Observation', id, status: 'final', subject: subject(p), code: code(LOINC, 'cmp'), valueQuantity: { value, unit }, effectiveDateTime: '2025-01-15' });
for (const id of ['cdup1', 'cdup2']) cAdd({ resourceType: 'Observation', id, status: 'final', subject: subject('c6'), code: code(LOINC, 'dup'), valueQuantity: { value: 1, unit: 'u' }, effectiveDateTime: '2025-01-15' });   // same content, two ids
const cMed = (id, p, c) => cAdd({ resourceType: 'MedicationRequest', id, status: 'active', intent: 'order', subject: subject(p), medicationCodeableConcept: code('http://www.nlm.nih.gov/research/umls/rxnorm', c), authoredOn: '2025-01-11' });
cMed('cm1', 'c1', 'mA'); cMed('cm2', 'c2', 'mA'); cMed('cm3', 'c3', 'mA'); cMed('cm4', 'c4', 'mB'); cMed('cm5', 'c5', 'mB');
for (const [id, p, cls, start] of [['ce1', 'c1', 'AMB', '2025-01-10'], ['ce2', 'c1', 'IMP', '2025-02-10'], ['ce3', 'c3', 'AMB', '2025-08-10'], ['ce4', 'c5', 'AMB', '2025-03-01']])
  cAdd({ resourceType: 'Encounter', id, status: 'finished', class: { code: cls }, subject: subject(p), period: { start } });
cAdd({ resourceType: 'Encounter', id: 'ce5', status: 'finished', class: { code: 'AMB' }, subject: subject('c1') });   // no date: left out of the periods
const CMPBUNDLE = { resourceType: 'Bundle', type: 'collection', entry: CMP };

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
    'reading-interval': { measure: test(LOINC, '2339-0') }, 'diagnosis-test-coverage': { measure: test(LOINC, '2339-0') }, 'test-value-distribution': glucose, 'test-mean-median': glucose, 'test-trend': glucose, 'abnormal-results': glucose,
    'diagnosis-by-age-gender': { diagnosis: diag(SNOMED, 'X') }, 'new-diagnosis-trend': { diagnosis: diag(SNOMED, 'X') }, 'test-percentiles': glucose, 'test-first-last-change': glucose,
    'diagnosis-to-medication': { diagnosis: diag(SNOMED, 'X'), item: { domain: 'medication', system: null, code: 'none' } }, 'diagnosis-to-test': { diagnosis: diag(SNOMED, 'X'), item: test(LOINC, '2339-0') },
    'medication-trend': { medication: { domain: 'medication', system: null, code: 'none' } }, 'medication-duration': { medication: { domain: 'medication', system: null, code: 'none' } },
    'medications-with-without-diagnosis': { diagnosis: diag(SNOMED, 'X') },
    'overdue-test': { diagnosis: diag(SNOMED, 'X'), measure: test(LOINC, '2339-0') }, 'follow-up-visit': { diagnosis: diag(SNOMED, 'X') },
    'pathway-funnel': { diagnosis: diag(SNOMED, 'X'), measure: test(LOINC, '2339-0'), medication: { domain: 'medication', system: null, code: 'none' } },
    'compare-test-groups': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(SNOMED, 'all'), ...glucose }, 'compare-medications-groups': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(SNOMED, 'all') },
    'compare-encounters-groups': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(SNOMED, 'all') },
    'compare-encounters-periods': { period_a: { kind: 'absolute', from: '2025-01-01', to: '2025-06-30' }, period_b: { kind: 'relative', value: 6, unit: 'month' } },
    'diagnosis-order': { diagnosis_a: diag(SNOMED, 'X'), diagnosis_b: diag(SNOMED, 'all') } };
  const { DEFINITIONS } = require('./routes-templates');
  const both = {}, failed = [];
  for (const d of DEFINITIONS) {
    try {
      const one = await run(d.id, params[d.id]), two = await run(d.id, params[d.id], 'group:hardone');   // hardone and hardone_2 hold the same records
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
  assert.deepStrictEqual([await pc(diag(SNOMED, 'X'), 'group:hardone'), await pc(diag(SNOMED, 'all'), 'group:hardone')], [1, MANY]);
  const dxGlucose = await runDx('test-mean-median', diag(SNOMED, 'X'), { measure: test(LOINC, '2339-0'), unit: 'mg/dL', group_by: 'gender' });
  assert.strictEqual(sum(dxGlucose.rows, 'tests'), 1, 'only the glucose result of the one patient with diagnosis X');
  const dxIcd = await runDx('test-mean-median', diag(ICD, 'X'), { measure: test(LOINC, '2339-0'), unit: 'mg/dL', group_by: 'gender' });
  assert.strictEqual(sum(dxIcd.rows, 'tests'), 1);
  assert.strictEqual((await runDx('patient-count', diag(SNOMED, 'X'), { gender: ['male'] })).rows[0].patients, 0, 'the filters still apply (p1 is female)');
  assert.deepStrictEqual((await runDx('patient-count', diag(SNOMED, 'X'))).drilldown.rows[0].ids, ['p1'], 'drill-down lists the patient');
  assert.ok((await runDx('patient-count', diag(SNOMED, 'X'))).english.startsWith('How many patients with code X are there?'));
  // time-of-day templates (C04), batch hardtime: patients with fever (t1-t6); t7 has another diagnosis
  const fever = diag(SNOMED, '386661006'), temp8 = test(LOINC, '8310-5');
  const ri = (hours, extra = {}, concept = fever) => runDx('reading-interval', concept, { measure: temp8, interval_hours: hours, ...extra }, 'batch:hardtime');
  const by = (res, label) => find(res.rows, { gap_between_readings: label });
  let r6 = await ri(6);
  assert.deepStrictEqual(r6.rows.map(r => r.gap_between_readings), ['only one reading', 'within 6 hours', 'up to 12 hours', 'longer than 12 hours'], 'ordered by gap');
  assert.deepStrictEqual([by(r6, 'only one reading').patients, by(r6, 'only one reading').gaps], [2, 0], 't2 and t5 have one reading each (t5 is old, but there is no period here); t3 has dates only and is left out');
  assert.deepStrictEqual([by(r6, 'within 6 hours').gaps, by(r6, 'within 6 hours').patients, by(r6, 'up to 12 hours').gaps, by(r6, 'longer than 12 hours').gaps], [2, 2, 1, 1], 'gaps 6 and 5 within; 8 up to 12; 24 longer');
  assert.strictEqual(Number(by(r6, 'within 6 hours').median_gap_hours), 5.5);
  assert.strictEqual(sum(r6.rows, 'gaps'), 4);
  const r5 = await ri(5);
  assert.deepStrictEqual([by(r5, 'within 5 hours').gaps, by(r5, 'up to 10 hours').gaps, by(r5, 'longer than 10 hours').gaps], [1, 2, 1], 'the target moves the bands: 5 within; 6 and 8 up to 10; 24 longer');
  const rp = await ri(6, { period: { kind: 'absolute', from: '2025-01-01', to: '2025-12-31' } });
  assert.strictEqual(by(rp, 'only one reading').patients, 1, 'the 2024 reading of t5 is outside the period');
  assert.strictEqual(sum(rp.rows, 'gaps'), 4);
  assert.ok(!r6.rows.some(r => /t7/.test(JSON.stringify(r))) && (await ri(6, {}, diag(SNOMED, 'other'))).rows.map(r => r.gaps).join() === '1', 'the diagnosis population decides whose readings count: t7 has two readings 1 hour apart, so one gap');
  assert.deepStrictEqual(by(r6, 'longer than 12 hours').patients, 1);
  assert.deepStrictEqual(r6.drilldown.rows[r6.rows.findIndex(r => r.gap_between_readings === 'longer than 12 hours')].ids, ['t1'], 'drill-down names the patient behind a band');
  assert.strictEqual((await ri(6, { gender: ['male'] })).rows.length > 0, true);
  // one date-time reading and no pair: the only-one-reading row, nothing else
  const one = await runDx('reading-interval', diag(SNOMED, '386661006'), { measure: test(LOINC, '9279-1'), interval_hours: 6 }, 'batch:hardtime');
  assert.deepStrictEqual(one.rows.map(r => [r.gap_between_readings, r.gaps, r.patients]), [['only one reading', 0, 1]], 't6 has fever and one respiratory-rate reading');
  const cov = (parameters, concept = fever, batch = 'batch:hardtime') => runDx('diagnosis-test-coverage', concept, { measure: temp8, ...parameters }, batch);
  const abs = { period: { kind: 'absolute', from: '2025-01-01', to: '2025-12-31' } };
  const c1 = (await cov(abs)).rows[0];
  assert.deepStrictEqual([c1.patients, c1.with_test, c1.without_test, Number(c1.percent)], [6, 4, 2, 66.7], 't1-t4 have a dated temperature in 2025 (t3 date only counts, it has a date); t5 old, t6 has none');
  const c2 = (await cov({})).rows[0];
  assert.ok(c2.patients === 6 && c2.with_test <= 4, 'the default period is the last 12 months back from the as-of date');
  assert.strictEqual((await cov(abs, diag(SNOMED, 'nothing'))).rows[0].patients, 0);
  assert.deepStrictEqual((await cov(abs, fever, '')).rows[0].with_test, 4, 'all batches (the fever patients are only in hardtime)');
  assert.deepStrictEqual((await cov(abs)).drilldown.rows[0].ids.sort(), ['t1', 't2', 't3', 't4'], 'drill-down lists the patients with the test');
  // round 2 templates against known answers
  const pat = async (id, parameters = {}) => (await run(id, parameters, 'batch:hardpat')).rows;
  const counts = rows => rows.map(r => [r.number_recorded, r.patients]);
  assert.deepStrictEqual(counts(await pat('diagnoses-per-patient')), [[0, 1], [1, 1], [2, 1]]);
  assert.deepStrictEqual(counts(await pat('medications-per-patient')), [[0, 1], [1, 1], [2, 1]]);
  assert.deepStrictEqual(counts(await pat('encounters-per-patient')), [[0, 1], [1, 1], [2, 1]]);
  const R = diag(SNOMED, 'R'), m111 = { domain: 'medication', system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '111' };
  const ag = (await pat('diagnosis-by-age-gender', { diagnosis: R }))[0];
  assert.deepStrictEqual([ag.with_diagnosis, ag.patients, Number(ag.percent)], [2, 3, 66.7]);
  assert.deepStrictEqual((await pat('new-diagnosis-trend', { diagnosis: R })).map(r => [r.period, r.patients]), [['2025-01', 1], ['2025-02', 1]]);
  assert.deepStrictEqual((await pat('encounter-trend')).map(r => [r.period, r.encounters]), [['2025-01', 1], ['2025-02', 1], ['2025-03', 1]]);
  const st = (await pat('test-percentiles', { measure: test(LOINC, 'pat'), unit: 'u' }))[0];
  assert.deepStrictEqual([st.tests, Number(st.lowest), Number(st.median), Number(st.highest)], [4, 10, 16, 20]);
  assert.deepStrictEqual((await pat('test-first-last-change', { measure: test(LOINC, 'pat'), unit: 'u' })).map(r => [r.direction, r.patients, Number(r.mean_change)]), [['higher', 1, 4], ['lower', 1, -2]]);
  assert.deepStrictEqual((await pat('diagnosis-to-medication', { diagnosis: R, item: m111 })).map(r => [r.time_to_first, r.patients]), [['2 1-30 days', 1], ['6 none recorded', 1]]);
  assert.deepStrictEqual((await pat('diagnosis-to-test', { diagnosis: R, item: test(LOINC, 'pat') })).map(r => [r.time_to_first, r.patients]), [['1 same day', 1], ['2 1-30 days', 1]]);
  assert.deepStrictEqual((await pat('medication-trend', { medication: m111 })).map(r => [r.period, r.records]), [['2024-01', 1], ['2025-01', 1], ['2025-03', 1]]);
  assert.deepStrictEqual((await pat('medication-pairs')).map(r => [r.code_a, r.code_b, r.patients]), [['111', '222', 1]]);
  assert.deepStrictEqual((await pat('medications-with-without-diagnosis', { diagnosis: diag(SNOMED, 'S') })).map(r => [r.code, Number(r.percent_with), Number(r.percent_without)]), [['111', 100, 50], ['222', 100, 0]]);
  assert.deepStrictEqual((await pat('medication-duration', { medication: m111 })).map(r => [r.time_on_record, r.patients]), [['1 one date only', 1], ['3 31-90 days', 1]]);
  assert.deepStrictEqual((await pat('diagnosis-pairs')).map(r => [r.code_a, r.code_b, r.patients]), [['R', 'S', 1]]);
  assert.deepStrictEqual(await pat('diagnosis-triples'), []);
  assert.deepStrictEqual((await pat('diagnosis-order', { diagnosis_a: diag(SNOMED, 'R'), diagnosis_b: diag(SNOMED, 'S') })).map(r => [r.first_recorded, r.patients]), [['same day', 1]]);
  const los = (await pat('length-of-stay')).find(r => r.type === 'IMP');
  assert.deepStrictEqual([los.encounters, Number(los.mean_days), los.longest_days], [1, 3, 3]);
  const again = async days => (await pat('repeat-visit', { days })).map(r => [r.outcome, r.patients]);
  assert.deepStrictEqual(await again(30), [['no repeat visit', 2]]);
  assert.deepStrictEqual(await again(31), [['no repeat visit', 1], ['repeat visit', 1]]);
  assert.deepStrictEqual((await pat('procedure-trend')).map(r => [r.period, r.records]), [['2025-01', 2]]);
  assert.deepStrictEqual((await pat('tests-by-encounter-type')).map(r => [r.type, r.results, r.patients]), [['IMP', 1, 1], ['no encounter on that date', 3, 2]]);
  // overdue: R is q1 and q2, both last tested 2025-03-01; the data ends 2025-06-01 (q1's second R record)
  const due = async (months, t = 'pat') => (await pat('overdue-test', { diagnosis: R, measure: test(LOINC, t), months })).map(r => [r.status, r.patients]);
  assert.deepStrictEqual(await due(12), [['1 up to date', 2]]);
  assert.deepStrictEqual(await due(2), [['2 overdue', 2]]);
  assert.deepStrictEqual(await due(2, 'none'), [['3 none recorded', 2]]);
  // q1 is seen 4 days after 2025-01-01; q2 (diagnosed 2025-02-01) is first seen 28 days later
  const fu = async days => (await pat('follow-up-visit', { diagnosis: R, days })).map(r => [r.status, r.patients]);
  assert.deepStrictEqual(await fu(30), [['1 visit recorded', 2]]);
  assert.deepStrictEqual(await fu(7), [['1 visit recorded', 1], ['2 no visit recorded', 1]]);
  assert.deepStrictEqual((await pat('pathway-funnel', { diagnosis: R, measure: test(LOINC, 'pat'), medication: m111 })).map(r => [r.step, r.patients]), [['1 diagnosis', 2], ['2 then the test', 2], ['3 then the medication', 1]]);
  // comparison (P06), batch hardcmp: c5 has both diagnoses and is in neither group
  const cmp = async (id, parameters = {}) => (await run(id, { diagnosis_a: diag(SNOMED, 'CA'), diagnosis_b: diag(SNOMED, 'CB'), ...parameters }, 'batch:hardcmp')).rows;
  const ct = await cmp('compare-test-groups', { measure: test(LOINC, 'cmp'), unit: 'u' });
  assert.deepStrictEqual(ct.map(r => [r.comparison_group, r.patients, r.tests, Number(r.mean), Number(r.median), Number(r.lowest), Number(r.highest), Number(r.mean_minus_group_a)]),
    [['A only', 2, 2, 15, 15, 10, 20, 0], ['B only', 2, 2, 40, 40, 30, 50, 25]]);
  const cmed = await cmp('compare-medications-groups');
  assert.deepStrictEqual(cmed.map(r => [r.code, r.patients_a, r.patients_b, Number(r.percent_a), Number(r.percent_b), Number(r.difference_points)]),
    [['mA', 2, 1, 100, 50, 50], ['mB', 0, 1, 0, 50, -50]]);
  const cenc = await cmp('compare-encounters-groups');
  assert.deepStrictEqual(cenc.map(r => [r.comparison_group, r.patients, r.with_encounter, Number(r.percent_with_encounter), r.encounters, Number(r.mean_per_patient), Number(r.median_per_patient)]),
    [['A only', 2, 1, 50, 3, 1.5, 1.5], ['B only', 2, 1, 50, 1, 0.5, 0.5]]);   // c1 has 3 encounters, one without a date: it counts here
  const cper = (await run('compare-encounters-periods', { period_a: { kind: 'absolute', from: '2025-01-01', to: '2025-06-30' }, period_b: { kind: 'absolute', from: '2025-07-01', to: '2025-12-31' } }, 'batch:hardcmp')).rows;
  assert.deepStrictEqual(cper.map(r => [r.encounter_type, r.encounters_period_1, r.encounters_period_2, r.difference, r.percent_change === null ? null : Number(r.percent_change)]),
    [['AMB', 2, 1, -1, -50], ['IMP', 1, 0, -1, -100]]);   // c1 and c5 in the first period, c3 in the second; the encounter with no date is left out
  assert.deepStrictEqual((await call('/api/templates/preview', { spec: { spec_version: '1.0', template_id: 'compare-test-groups', template_version: 1, parameters: { diagnosis_a: diag(SNOMED, 'CA'), diagnosis_b: diag(SNOMED, 'CA'), measure: test(LOINC, 'cmp'), unit: 'u' }, scope: { batch_id: 'batch:hardcmp' } } }).catch(e => ({ errors: [e.message] }))).errors.length > 0, true, 'the same diagnosis twice is refused');
  // data quality (P07)
  assert.deepStrictEqual(both['mixed-units'].rows.map(r => [r.code, r.unit, r.results, Number(r.percent), r.units_for_test]), [['2339-0', 'mg/dL', 3, 75, 2], ['2339-0', 'mmol/L', 1, 25, 2]]);
  const imp = both['impossible-values'].rows, hit = c => find(imp, { check: c });
  assert.deepStrictEqual([hit('patient: date after today').records, hit('observation: negative numeric result').records, hit('observation: date before 1900').records], [1, 1, 0]);
  const rep = (await run('repeated-records', {}, 'batch:hardcmp')).rows;
  assert.deepStrictEqual(rep.filter(r => r.repeated_content > 0).map(r => [r.resource, r.records, r.repeated_content]), [['observation', 9, 1]]);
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
    for (const batchId of ['hardone', 'hardone_2']) await call('/api/import-fhir', { batchId, bundle: BUNDLE });
    await call('/api/import-fhir', { batchId: 'hardtime', bundle: TIMEBUNDLE });
    await call('/api/import-fhir', { batchId: 'hardpat', bundle: PATBUNDLE });
    await call('/api/import-fhir', { batchId: 'hardcmp', bundle: CMPBUNDLE });
    await checks();
    console.log('test-templates-hard.js: all checks passed');
  } catch (e) { console.error(log.slice(-1500)); throw e; } finally { server.kill(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });
