'use strict';
// Analytics templates: what the chosen population has (blueprint §8.1) and whether each template can run on it.
// Capabilities are read from the imported tables only: a domain is "available" when it has rows here, a date field when
// some rows carry a date. Nothing is assumed from the FHIR specification. Table names come from listTables() (only
// [a-z0-9_]) and the domain list below, never from the browser. The caller supplies a read-only connection.
//
// A template definition may declare   requires: ['patient', { domain: 'observation', dates: true }, ...]
//   a string or { domain }          the domain must have rows
//   { domain, dates: true }         and its date field must be filled in
//   { domain, optional: true }      missing -> partial, not unavailable
// Status: ready | partial | unavailable, with the reasons in plain words. No requires = patient only.
//
// Option lists (blueprint §8.2): option_type is a fixed list; the server picks the view and the columns, the browser only
// sends the type, a search text and a limit. A concept is code + system + display + patients: the same code in two systems
// is two options, and display text alone is never a key. Source codes only (no enrichment).
//
// Self-test: node tpl-options.js --selftest
const pop = require('./population');
const { listTables, buildScope } = require('./custom-views');

// domain -> { label, date column (null when the table has none) }
const DOMAINS = {
  patient: { label: 'Patients', date: 'birth_date', dateLabel: 'birth date' },
  encounter: { label: 'Encounters', date: 'start_date', dateLabel: 'start date' },
  observation: { label: 'Observations (tests)', date: 'effective_date', dateLabel: 'result date' },
  diagnosis: { label: 'Conditions (diagnoses)', date: 'onset_date', dateLabel: 'onset date' },
  procedure: { label: 'Procedures', date: 'performed_date', dateLabel: 'performed date' },
  immunization: { label: 'Immunizations', date: 'occurrence_date', dateLabel: 'vaccination date' },
  medication: { label: 'Medications', date: 'prescribed_date', dateLabel: 'prescribed date' },
  allergy: { label: 'Allergies', date: null, dateLabel: null },
  coverage: { label: 'Coverage (insurance)', date: 'period_start', dateLabel: 'coverage start' },
  eob: { label: 'Claims', date: 'service_start', dateLabel: 'service date' }
};
const int = v => parseInt(v, 10) || 0;
const day = v => v === null || v === undefined ? null : (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);

// key: '' (everything), 'group:<base>' or 'batch:<suffix>'. cohort (optional) only supplies its population: counts are of
// the whole population, not of the cohort's patients.
// -> { population, batches, domains: { <domain>: { label, available, records, dated, dateLabel, from, to } } }
async function capabilities(db, key, cohort) {
  const { names, batches } = await listTables(db);
  const wanted = cohort ? cohort.population_scope : key;
  const k = wanted ? pop.toKey(String(wanted)) : null;
  if (wanted && !k) throw Object.assign(new Error('That population name is not valid.'), { status: 400 });
  const suffixes = k ? pop.suffixes(k, batches) : batches;
  if (!suffixes.length) throw Object.assign(new Error(k ? 'That population was not found.' : 'No imported data found. Import a batch or generate synthetic data first.'), { status: 404 });

  const domains = {};
  for (const [d, meta] of Object.entries(DOMAINS)) {
    const tables = suffixes.map(s => `fhir_${d}_${s}`).filter(t => names.has(t));
    let records = 0, dated = 0, from = null, to = null;
    if (tables.length) {
      const u = tables.map(t => `SELECT ${meta.date ? meta.date + '::date AS d' : 'NULL::date AS d'} FROM ${t}`).join(' UNION ALL ');
      const r = (await db.query(`SELECT count(*) AS records, count(d) AS dated, min(d) AS from_d, max(d) AS to_d FROM (${u}) u`)).rows[0];
      records = int(r.records); dated = int(r.dated); from = day(r.from_d); to = day(r.to_d);
    }
    domains[d] = { label: meta.label, available: records > 0, records, dated: meta.date ? dated : null, dateLabel: meta.dateLabel, from, to };
  }
  return { population: k || '', batches: suffixes, domains };
}

function status(def, caps) {
  const need = (def.requires && def.requires.length ? def.requires : ['patient']).map(r => typeof r === 'string' ? { domain: r } : r);
  const hard = [], soft = [];
  for (const r of need) {
    const c = caps.domains[r.domain], meta = DOMAINS[r.domain];
    if (!c || !meta) { hard.push(`Unknown data type "${r.domain}".`); continue; }
    const sink = r.optional ? soft : hard;
    if (!c.available) { sink.push(`No ${c.label.toLowerCase()} in this population.`); continue; }
    if (r.dates) {
      if (!meta.date) sink.push(`${c.label} have no dates.`);
      else if (c.dated === 0) sink.push(`No ${c.label.toLowerCase()} has a ${meta.dateLabel}.`);
      else if (c.dated < c.records) soft.push(`${c.records - c.dated} of ${c.records} ${c.label.toLowerCase()} have no ${meta.dateLabel}.`);
    }
  }
  return hard.length ? { status: 'unavailable', reasons: hard } : soft.length ? { status: 'partial', reasons: soft } : { status: 'ready', reasons: [] };
}

// type -> the scoped view (custom-views.js) and where the record keeps its human-readable name
const CONCEPTS = {
  'diagnosis-concepts': { view: 'dx', domain: 'diagnosis', name: `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')` },
  'observation-concepts': { view: 'ob', domain: 'observation', name: `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')` },
  'medication-concepts': { view: 'rx', domain: 'medication', name: `coalesce(j->'medicationCodeableConcept'->'coding'->0->>'display', j->'medicationCodeableConcept'->>'text')` },
  'procedure-concepts': { view: 'pr', domain: 'procedure', name: `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')` },
  'immunization-concepts': { view: 'im', domain: 'immunization', name: `coalesce(j->'vaccineCode'->'coding'->0->>'display', j->'vaccineCode'->>'text')` }
};
const DEFAULT_LIMIT = 50, MAX_LIMIT = 200, MAX_SEARCH = 100;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
// the search text is data: % _ and \ match themselves
const like = q => '%' + q.replace(/[\\%_]/g, c => '\\' + c) + '%';

// -> { type, items: [{ system, code, display, patients }], truncated, limit, search }  (most patients first)
// cohort: leave out for the active one, null for none (as buildScope)
async function concepts(db, key, type, { q, limit } = {}, cohort) {
  const def = Object.hasOwn(CONCEPTS, type) ? CONCEPTS[type] : null;
  if (!def) throw bad('Unknown option type.');
  const search = q === undefined || q === null ? '' : String(q).trim();
  if (search.length > MAX_SEARCH) throw bad(`The search text is limited to ${MAX_SEARCH} characters.`);
  const n = limit === undefined || limit === '' ? DEFAULT_LIMIT : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw bad(`The limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  const scope = await buildScope(db, key, null, cohort);
  const values = [], where = ['code IS NOT NULL'];
  if (search) { values.push(like(search)); where.push(`(code ILIKE $1 OR coalesce(${def.name}, '') ILIKE $1)`); }
  // one row per code and system; the most common name of the code is shown
  const sql = `${scope.with}
SELECT code_system AS system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${def.name}) AS display, count(DISTINCT patient_id)::int AS patients
FROM ${def.view} WHERE ${where.join(' AND ')} GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${n + 1}`;
  const rows = (await db.query(sql, values)).rows;
  return { type, items: rows.slice(0, n).map(r => ({ system: r.system || null, code: r.code, display: r.display || null, patients: int(r.patients) })),
    truncated: rows.length > n, limit: n, search };
}

// Short fixed value lists: the expression and the scoped view are chosen here, never by the browser
const VALUES = {
  'gender-values': { view: 'p', expr: `coalesce(gender, 'unknown')` },
  'encounter-types': { view: 'en', expr: 'btrim(cls)' },
  'observation-units': { view: 'ob', expr: 'btrim(unit)' },
  'allergy-severities': { view: 'al', expr: 'btrim(severity)' },
  'payer-types': { view: 'cv', expr: 'btrim(payer_type_code)' }
};
const VALUE_LIMIT = 100;
// -> { type, items: [{ value, patients }], truncated, limit }  (most patients first; blank values are left out)
// code (+ system): only for observation-units, the units one test is recorded in; a missing system matches a missing system
async function values(db, key, type, { limit, code, system } = {}, cohort) {
  const def = Object.hasOwn(VALUES, type) ? VALUES[type] : null;
  if (!def) throw bad('Unknown option type.');
  const given = code !== undefined && code !== null && code !== '';
  if (given && type !== 'observation-units') throw bad('A code can only be given for observation-units.');
  if (given && (typeof code !== 'string' || code.length > 100 || (system !== undefined && system !== null && (typeof system !== 'string' || system.length > 300)))) throw bad('That code or code system is not valid.');
  const n = limit === undefined || limit === '' ? VALUE_LIMIT : Number(limit);
  if (!Number.isInteger(n) || n < 1 || n > MAX_LIMIT) throw bad(`The limit must be a whole number from 1 to ${MAX_LIMIT}.`);
  const scope = await buildScope(db, key, null, cohort);
  const test = given ? ' AND btrim(code) = $1::text AND code_system IS NOT DISTINCT FROM $2::text' : '';
  const rows = (await db.query(`${scope.with}
SELECT ${def.expr} AS value, count(DISTINCT patient_id)::int AS patients FROM ${def.view} WHERE ${def.expr} IS NOT NULL AND ${def.expr} <> ''${test} GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT ${n + 1}`, given ? [code.trim(), system ? system : null] : [])).rows;
  return { type, items: rows.slice(0, n).map(r => ({ value: r.value, patients: int(r.patients) })), truncated: rows.length > n, limit: n };
}

// What a template may group by. Offered only when the data can support it (same rules as status()).
const GROUPING = [
  { id: 'gender', label: 'Recorded gender', requires: ['patient'] },
  { id: 'age_band', label: 'Age band', requires: [{ domain: 'patient', dates: true }] },
  { id: 'encounter_type', label: 'Encounter type', requires: ['encounter'] },
  { id: 'observation_unit', label: 'Test unit', requires: ['observation'] },
  { id: 'allergy_severity', label: 'Allergy severity', requires: ['allergy'] },
  { id: 'payer_type', label: 'Payer type', requires: ['coverage'] }
];
const CLINICAL_DATES = ['encounter', 'observation', 'diagnosis', 'procedure', 'immunization', 'medication'];

// -> { type, items: [{ id, label, available, reasons }] }
async function grouping(db, key, cohort) {
  const caps = await capabilities(db, key, cohort);
  return { type: 'available-grouping-fields', items: GROUPING.map(g => { const st = status(g, caps); return { id: g.id, label: g.label, available: st.status !== 'unavailable', reasons: st.reasons }; }) };
}

// The as-of date (latest clinical date, the anchor of "last N months") and the clinical date coverage per data type.
// Birth dates and coverage / claim dates are not clinical and are left out of from / to.
async function dateRange(db, key, cohort) {
  const caps = await capabilities(db, key, cohort);
  const scope = await buildScope(db, key, null, cohort);
  const list = CLINICAL_DATES.map(d => ({ domain: d, label: caps.domains[d].label, dated: caps.domains[d].dated, records: caps.domains[d].records, from: caps.domains[d].from, to: caps.domains[d].to })).filter(x => x.dated > 0);
  const from = list.map(x => x.from).sort()[0] || null, to = list.map(x => x.to).sort().reverse()[0] || null;
  return { type: 'available-date-range', asOf: scope.asOf, from, to, domains: list };
}

// One entry for every option type
async function list(db, key, type, opts, cohort) {
  if (Object.hasOwn(CONCEPTS, type)) return concepts(db, key, type, opts, cohort);
  if (Object.hasOwn(VALUES, type)) return values(db, key, type, opts, cohort);
  if (type === 'available-grouping-fields') return grouping(db, key, cohort);
  if (type === 'available-date-range') return dateRange(db, key, cohort);
  throw bad('Unknown option type.');
}
const OPTION_TYPES = () => [...Object.keys(CONCEPTS), ...Object.keys(VALUES), 'available-grouping-fields', 'available-date-range'];

module.exports = { capabilities, status, concepts, values, grouping, dateRange, list, DOMAINS, OPTION_TYPES, CONCEPT_TYPES: Object.keys(CONCEPTS) };

module.exports.selftest = async () => {
  const assert = require('assert');
  const tables = ['fhir_patient_a', 'fhir_patient_a_2', 'fhir_observation_a', 'fhir_diagnosis_a_2'];
  const asked = [];
  const rowsFor = sql => /information_schema/.test(sql) ? tables.map(t => ({ table_name: t }))
    : /fhir_observation_a/.test(sql) ? [{ records: '10', dated: '7', from_d: new Date('2020-01-05'), to_d: '2024-03-09' }]
    : /fhir_patient/.test(sql) ? [{ records: '4', dated: '4', from_d: '1950-01-01', to_d: '2001-02-03' }]
    : [{ records: '0', dated: '0', from_d: null, to_d: null }];
  const db = { query: async sql => { asked.push(sql); return { rows: rowsFor(sql) }; } };
  const c = await capabilities(db, 'group:a');
  assert.deepStrictEqual(c.batches, ['a', 'a_2']);
  assert.strictEqual(c.domains.patient.records, 4);
  assert.deepStrictEqual([c.domains.observation.records, c.domains.observation.dated, c.domains.observation.from], [10, 7, '2020-01-05']);
  assert.strictEqual(c.domains.allergy.available, false);          // table missing: not queried
  assert.strictEqual(c.domains.diagnosis.available, false);        // group a: its table is fhir_diagnosis_a_2 but rows are 0 here
  assert.ok(!asked.some(s => /fhir_allergy/.test(s)));
  assert.strictEqual(status({}, c).status, 'ready');               // no requires: patients only
  assert.strictEqual(status({ requires: ['patient', 'allergy'] }, c).status, 'unavailable');
  assert.strictEqual(status({ requires: ['patient', { domain: 'allergy', optional: true }] }, c).status, 'partial');
  const part = status({ requires: [{ domain: 'observation', dates: true }] }, c);
  assert.strictEqual(part.status, 'partial'); assert.ok(/3 of 10/.test(part.reasons[0]));
  assert.strictEqual(status({ requires: [{ domain: 'patient', dates: true }, { domain: 'allergy', dates: true }] }, c).status, 'unavailable');
  assert.strictEqual(status({ requires: ['nonsense'] }, c).status, 'unavailable');
  await assert.rejects(() => capabilities(db, 'group:zzz'), e => e.status === 404);
  await assert.rejects(() => capabilities(db, '!!!'), e => e.status === 400);
  await assert.rejects(() => capabilities(db, 'batch:a', { population_scope: 'group:zzz' }), e => e.status === 404);   // a cohort's population wins
  // option lists: the SQL is made here, the browser's text is only ever a bound value
  const seen = [];
  const cdb = { query: async (sql, v) => {
    seen.push({ sql, v });
    if (/information_schema/.test(sql)) return { rows: tables.map(t => ({ table_name: t })) };
    if (/max\(effective_date\)/.test(sql)) return { rows: [{ d: '2024-03-09', n: '4' }] };
    return { rows: [1, 2, 3].map(i => ({ system: i === 3 ? null : 'http://snomed.info/sct', code: 'c' + i, display: i === 2 ? null : 'Name ' + i, patients: String(10 - i) })) };
  } };
  const r = await concepts(cdb, 'group:a', 'diagnosis-concepts', { limit: 2 }, null);
  assert.deepStrictEqual(r.items, [{ system: 'http://snomed.info/sct', code: 'c1', display: 'Name 1', patients: 9 }, { system: 'http://snomed.info/sct', code: 'c2', display: null, patients: 8 }]);
  assert.ok(r.truncated && r.limit === 2);
  const last = seen[seen.length - 1];
  assert.ok(/FROM dx WHERE code IS NOT NULL GROUP BY/.test(last.sql) && /LIMIT 3$/.test(last.sql) && /btrim\(code\)/.test(last.sql) && last.v.length === 0);
  await concepts(cdb, '', 'medication-concepts', { q: "100%_x'; DROP TABLE y;--" }, null);
  const m = seen[seen.length - 1];
  assert.ok(/FROM rx WHERE/.test(m.sql) && !/DROP/.test(m.sql) && m.v[0] === "%100\\%\\_x'; DROP TABLE y;--%");
  for (const t of ['observation-concepts', 'procedure-concepts', 'immunization-concepts']) assert.strictEqual((await concepts(cdb, '', t, {}, null)).truncated, false);
  for (const bad of ['__proto__', 'dx', 'sql', undefined]) await assert.rejects(() => concepts(cdb, '', bad, {}, null), e => e.status === 400);
  for (const limit of ['0', '201', '1.5', 'x']) await assert.rejects(() => concepts(cdb, '', 'diagnosis-concepts', { limit }, null), e => e.status === 400);
  await assert.rejects(() => concepts(cdb, '', 'diagnosis-concepts', { q: 'x'.repeat(101) }, null), e => e.status === 400);
  // short lists, grouping fields, date range
  const vdb = { query: async (sql, v) => {
    seen.push({ sql, v });
    if (/information_schema/.test(sql)) return { rows: tables.map(t => ({ table_name: t })) };
    if (/max\(effective_date\)/.test(sql)) return { rows: [{ d: '2024-03-09', n: '4' }] };
    if (/count\(\*\) AS records/.test(sql)) return { rows: rowsFor(sql) };
    return { rows: [{ value: 'female', patients: '5' }, { value: 'male', patients: '3' }, { value: 'other', patients: '1' }] };
  } };
  const g = await values(vdb, 'group:a', 'gender-values', { limit: 2 }, null);
  assert.deepStrictEqual(g.items, [{ value: 'female', patients: 5 }, { value: 'male', patients: 3 }]); assert.ok(g.truncated);
  assert.ok(/FROM p WHERE coalesce\(gender, 'unknown'\) IS NOT NULL/.test(seen[seen.length - 1].sql));
  for (const [t, v] of [['encounter-types', 'en'], ['observation-units', 'ob'], ['allergy-severities', 'al'], ['payer-types', 'cv']]) {
    await values(vdb, '', t, {}, null); assert.ok(new RegExp(`FROM ${v} WHERE`).test(seen[seen.length - 1].sql), t);
  }
  await assert.rejects(() => values(vdb, '', 'diagnosis-concepts', {}, null), e => e.status === 400);
  await values(vdb, '', 'observation-units', { code: '4548-4', system: 'http://loinc.org' }, null);
  const un = seen[seen.length - 1]; assert.ok(/btrim\(code\) = \$1::text AND code_system IS NOT DISTINCT FROM \$2::text/.test(un.sql)); assert.deepStrictEqual(un.v, ['4548-4', 'http://loinc.org']);
  await values(vdb, '', 'observation-units', { code: '1' }, null); assert.deepStrictEqual(seen[seen.length - 1].v, ['1', null]);
  await assert.rejects(() => values(vdb, '', 'gender-values', { code: '1' }, null), e => e.status === 400);
  await assert.rejects(() => values(vdb, '', 'observation-units', { code: 'x'.repeat(101) }, null), e => e.status === 400);
  const gf = await grouping(vdb, 'group:a', null);
  const by = Object.fromEntries(gf.items.map(i => [i.id, i]));
  assert.ok(by.gender.available && by.age_band.available && !by.encounter_type.available && /encounters/i.test(by.encounter_type.reasons[0]));
  const dr = await dateRange(vdb, 'group:a', null);
  assert.deepStrictEqual([dr.asOf, dr.from, dr.to, dr.domains.map(d => d.domain)], ['2024-03-09', '2020-01-05', '2024-03-09', ['observation']]);
  assert.strictEqual((await list(vdb, 'group:a', 'available-date-range', {}, null)).type, 'available-date-range');
  await assert.rejects(() => list(vdb, '', 'nonsense', {}, null), e => e.status === 400);
  assert.ok(OPTION_TYPES().length === 12);
  console.log('tpl-options.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
