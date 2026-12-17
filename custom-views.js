'use strict';
// The views a custom query may read (p, dx, ob, rx, pr, en, al, im, cv, cl, ref), built over the chosen batches.
// Taken from VibeRounds-Clinical-Analytics-App (analytics.js, resolveScope).
// An active cohort (cohort-store.js) replaces the chosen batches with its own population and narrows the patients.
// V3 / V5: approved enrichment codes are joined onto the domains in `enrich`; without it the views are the plain ones.
const pop = require('./population');
const cohorts = require('./cohort-store');
const { checkCohortCriteria } = require('./sql-guard');
const { normSql, ENRICH_DOMAINS, ENRICH_OK, normalizeEnrich } = require('./enrich-keys');
const bad = (msg, status) => Object.assign(new Error(msg), { status });
const tbl = (type, s) => `fhir_${type}_${s}`;

async function listTables(db) {
  const r = await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name LIKE 'fhir\\_%'`);
  const names = new Set(r.rows.map(x => x.table_name));
  // Table names become part of SQL text, so only plain ones are taken
  const batches = [...names].map(n => (n.match(/^fhir_patient_([a-z0-9_]+)$/) || [])[1]).filter(Boolean).sort();
  return { names, batches };
}

// batchId empty = all batches; otherwise a batch name, 'batch:<suffix>' or 'group:<base>' (population.js). -> { with, batches, asOf, patients, cohort }
// cohort: leave out to use the active one (its population then wins over batchId); null for none.
async function buildScope(db, batchId, enrichOpt, cohort) {
  const enrich = normalizeEnrich(enrichOpt) || [];
  const use = cohort === undefined ? await cohorts.active() : cohort;
  const { names, batches } = await listTables(db);
  const wanted = use ? use.population_scope : batchId;
  const key = wanted ? pop.toKey(String(wanted)) : null;
  const suffixes = wanted ? pop.suffixes(key, batches) : batches;
  if (!suffixes.length) throw bad(wanted ? 'That batch or batch group was not found.' : 'No imported data found. Import a batch or generate synthetic data first.', 404);

  let narrowed = null;   // SQL of the cohort's patients
  if (use && use.criteria_sql) {
    const c = checkCohortCriteria(use.criteria_sql);   // checked again: the stored text goes into SQL
    if (!c.ok) throw bad('Cohort "' + use.name + '": ' + c.error);
    // The criteria see the whole population, without enrichment, so a cohort holds the same patients under every method
    const whole = await buildScope(db, key, null, null);
    const where = /^\s*(?:select|with)\b/i.test(c.sql) ? `patient_id IN (SELECT q.patient_id FROM (\n${c.sql}\n) q)` : `(\n${c.sql}\n)`;
    narrowed = `${whole.with} SELECT patient_id, gender, birth_date, pj FROM p WHERE ${where}`;
  }
    const un = (type, cols, emptyCols) => {
      const parts = suffixes.filter(s => names.has(tbl(type, s))).map(s => `SELECT ${cols} FROM ${tbl(type, s)}`);
      return parts.length ? parts.join(' UNION ALL ') : `SELECT ${emptyCols} WHERE false`;
    };
    const pParts = suffixes.map(s => `SELECT patient_id, gender, birth_date, json_content AS pj FROM ${tbl('patient', s)}`);
    const inP = 'patient_id IN (SELECT patient_id FROM p)';
    // These three tables store no code system: read it from the record's first coding, only when that coding supplied the stored code
    // (a medication code can also come from a referenced Medication resource, whose system is not kept: NULL then).
    const systemOf = (concept, col) => `CASE WHEN btrim(json_content->'${concept}'->'coding'->0->>'code') = btrim(${col}) THEN json_content->'${concept}'->'coding'->0->>'system' END AS code_system`;
    const plain = {
      dx: `SELECT patient_id, code, code_system, onset_date::date AS onset_date, json_content AS j FROM (${un('diagnosis', 'patient_id, code, code_system, onset_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::text AS code_system, NULL::date AS onset_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      ob: `SELECT patient_id, code, code_system, value, unit, effective_date, json_content AS j FROM (${un('observation', 'patient_id, code, code_system, value, unit, effective_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::text AS code_system, NULL::numeric AS value, NULL::text AS unit, NULL::timestamp AS effective_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      rx: `SELECT patient_id, medication_code AS code, ${systemOf('medicationCodeableConcept', 'medication_code')}, prescribed_date, json_content AS j FROM (${un('medication', 'patient_id, medication_code, prescribed_date, json_content', `NULL::text AS patient_id, NULL::text AS medication_code, NULL::timestamp AS prescribed_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      pr: `SELECT patient_id, code, ${systemOf('code', 'code')}, performed_date, json_content AS j FROM (${un('procedure', 'patient_id, code, performed_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::timestamp AS performed_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      al: `SELECT patient_id, substance, reaction, severity, json_content AS j FROM (${un('allergy', 'patient_id, substance, reaction, severity, json_content', `NULL::text AS patient_id, NULL::text AS substance, NULL::text AS reaction, NULL::text AS severity, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      im: `SELECT patient_id, vaccine_code AS code, ${systemOf('vaccineCode', 'vaccine_code')}, occurrence_date, json_content AS j FROM (${un('immunization', 'patient_id, vaccine_code, occurrence_date, json_content', `NULL::text AS patient_id, NULL::text AS vaccine_code, NULL::timestamp AS occurrence_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`
    };
    // Insurance (I3): coded by construction, so never enriched. A batch without the table gives an empty view.
    const cv = `SELECT patient_id, payer_type_code, payer_name, plan_name, status, period_start, period_end FROM (${un('coverage', 'patient_id, payer_type_code, payer_name, plan_name, status, period_start, period_end', `NULL::text AS patient_id, NULL::text AS payer_type_code, NULL::text AS payer_name, NULL::text AS plan_name, NULL::text AS status, NULL::date AS period_start, NULL::date AS period_end`)}) u WHERE ${inP}`;
    // A bare Claim whose ExplanationOfBenefit arrived in another upload chunk was stored too: count the ExplanationOfBenefit only.
    const clCols = 'patient_id, encounter_id, claim_type, status, outcome, service_start, billed_amount, allowed_amount, paid_amount, patient_amount, payer_type_code, currency, fhir_resource_id AS claim_id';
    const clParts = suffixes.filter(s => names.has(tbl('eob', s))).map(s => `SELECT ${clCols} FROM ${tbl('eob', s)} c WHERE c.fhir_resource_type <> 'Claim' OR NOT EXISTS (SELECT 1 FROM ${tbl('eob', s)} e WHERE e.patient_id = c.patient_id AND e.fhir_resource_type = 'ExplanationOfBenefit' AND regexp_replace(e.json_content #>> '{claim,reference}', '^(urn:uuid:|.*Claim/)', '') = substr(c.fhir_resource_id, 7))`);
    const cl = `SELECT ${clCols.replace('fhir_resource_id AS ', '')} FROM (${clParts.length ? clParts.join(' UNION ALL ') : `SELECT NULL::text AS patient_id, NULL::text AS encounter_id, NULL::text AS claim_type, NULL::text AS status, NULL::text AS outcome, NULL::timestamp AS service_start, NULL::numeric AS billed_amount, NULL::numeric AS allowed_amount, NULL::numeric AS paid_amount, NULL::numeric AS patient_amount, NULL::text AS payer_type_code, NULL::text AS currency, NULL::text AS claim_id WHERE false`}) u WHERE ${inP}`;
  // Source code wins: only a record with no source code takes the approved code of its normalized text; code_source says which it got.
  const keep = { dx: ['patient_id', 'onset_date'], ob: ['patient_id', 'value', 'unit', 'effective_date'], rx: ['patient_id', 'prescribed_date'], pr: ['patient_id', 'performed_date'], im: ['patient_id', 'occurrence_date'] };
  const cte = d => {
    if (!enrich.includes(d)) return `${d} AS (${plain[d]})`;
    const E = ENRICH_DOMAINS[d], take = 'x.src IS NULL AND e.code IS NOT NULL';
    const from = `FROM (SELECT m.*, ${E.src} AS src, ${normSql(E.name)} AS tk FROM (${plain[d]}) m) x LEFT JOIN enr e ON e.domain = '${d}' AND e.text_key = x.tk`;
    const source = `CASE WHEN x.src IS NOT NULL THEN 'source' WHEN e.code IS NOT NULL THEN 'enriched' END AS code_source`;
    if (d === 'al') {   // allergies have no code column: the approved code goes into the record's JSON and into a code column
      const patched = `CASE WHEN ${take} THEN jsonb_set(x.j, '{code}', COALESCE(x.j->'code', '{}'::jsonb) || jsonb_build_object('coding', jsonb_build_array(jsonb_build_object('system', e.system, 'code', btrim(e.code), 'display', e.display)))) ELSE x.j END`;
      return `al AS (SELECT x.patient_id, x.substance, x.reaction, x.severity, ${patched} AS j, CASE WHEN ${take} THEN btrim(e.code) ELSE x.src END AS code, ${source} ${from})`;
    }
    const system = `CASE WHEN ${take} THEN e.system ELSE x.code_system END AS code_system`;
    return `${d} AS (SELECT ${keep[d].map(c => 'x.' + c).join(', ')}, CASE WHEN ${take} THEN btrim(e.code) ELSE x.code END AS code, ${system}, x.j, ${source} ${from})`;
  };
  // Domain names come from a fixed list (normalizeEnrich), so they are safe inside the SQL text
  const enr = enrich.length ? `enr AS (SELECT domain, text_key, system, code, display FROM code_enrichment WHERE ${ENRICH_OK} AND domain IN (${enrich.map(d => `'${d}'`).join(', ')})),\n    ` : '';
  // One row per patient_id even when the same id sits in several batches: duplicates would multiply joins
  const people = narrowed || `SELECT DISTINCT ON (patient_id) patient_id, gender, birth_date, pj FROM (${pParts.join(' UNION ALL ')}) pu ORDER BY patient_id`;
  const withSql = `WITH ${enr}p AS (${people}),
    ${Object.keys(plain).map(cte).join(',\n    ')},
    en AS (SELECT patient_id, encounter_type AS cls, start_date, end_date, json_content AS j FROM (${un('encounter', 'patient_id, encounter_type, start_date, end_date, json_content', `NULL::text AS patient_id, NULL::text AS encounter_type, NULL::timestamp AS start_date, NULL::timestamp AS end_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}),
    cv AS (${cv}),
    cl AS (${cl})`;
  // The as-of date is the latest clinical date in the data
  const d = (await db.query(`${withSql} SELECT to_char(GREATEST((SELECT max(effective_date) FROM ob), (SELECT max(start_date) FROM en), (SELECT max(onset_date) FROM dx), (SELECT max(prescribed_date) FROM rx), (SELECT max(performed_date) FROM pr)), 'YYYY-MM-DD') AS d, (SELECT count(*)::int FROM p) AS n`)).rows[0];
  const asOf = d.d || new Date().toISOString().slice(0, 10);
  return { with: `${withSql}, ref AS (SELECT '${asOf}'::date AS d)`, batches: suffixes, asOf, patients: d.n, enrich, cohort: use && use.name ? { id: String(use.id || ''), name: use.name } : null };
}

module.exports = { listTables, buildScope };
