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
      else if (c.dated < c.records) soft.push(`${c.records - c.dated} of ${c.records} ${c.label.toLowerCase()} have no ${meta.dateLabel}; they are left out.`);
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

module.exports = { capabilities, status, concepts, DOMAINS, CONCEPT_TYPES: Object.keys(CONCEPTS) };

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
  console.log('tpl-options.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
