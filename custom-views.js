'use strict';
// The views a custom query may read (p, dx, ob, rx, pr, en, al, im, cv, cl, ref), built over the chosen batches.
// Taken from VibeRounds-Clinical-Analytics-App (analytics.js, resolveScope). Cohorts and code enrichment are left out.
const pop = require('./population');
const bad = (msg, status) => Object.assign(new Error(msg), { status });
const tbl = (type, s) => `fhir_${type}_${s}`;

async function listTables(db) {
  const r = await db.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name LIKE 'fhir\\_%'`);
  const names = new Set(r.rows.map(x => x.table_name));
  // Table names become part of SQL text, so only plain ones are taken
  const batches = [...names].map(n => (n.match(/^fhir_patient_([a-z0-9_]+)$/) || [])[1]).filter(Boolean).sort();
  return { names, batches };
}

// batchId empty = all batches; otherwise a batch name, 'batch:<suffix>' or 'group:<base>' (population.js). -> { with, batches, asOf, patients }
async function buildScope(db, batchId) {
  const { names, batches } = await listTables(db);
  const key = batchId ? pop.toKey(String(batchId)) : null;
  const suffixes = batchId ? pop.suffixes(key, batches) : batches;
  if (!suffixes.length) throw bad(batchId ? 'That batch or batch group was not found.' : 'No imported data found. Import a batch or generate synthetic data first.', 404);
    const un = (type, cols, emptyCols) => {
      const parts = suffixes.filter(s => names.has(tbl(type, s))).map(s => `SELECT ${cols} FROM ${tbl(type, s)}`);
      return parts.length ? parts.join(' UNION ALL ') : `SELECT ${emptyCols} WHERE false`;
    };
    const pParts = suffixes.map(s => `SELECT patient_id, gender, birth_date, json_content AS pj FROM ${tbl('patient', s)}`);
    const inP = 'patient_id IN (SELECT patient_id FROM p)';
    const plain = {
      dx: `SELECT patient_id, code, code_system, onset_date::date AS onset_date, json_content AS j FROM (${un('diagnosis', 'patient_id, code, code_system, onset_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::text AS code_system, NULL::date AS onset_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      ob: `SELECT patient_id, code, code_system, value, unit, effective_date, json_content AS j FROM (${un('observation', 'patient_id, code, code_system, value, unit, effective_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::text AS code_system, NULL::numeric AS value, NULL::text AS unit, NULL::timestamp AS effective_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      rx: `SELECT patient_id, medication_code AS code, prescribed_date, json_content AS j FROM (${un('medication', 'patient_id, medication_code, prescribed_date, json_content', `NULL::text AS patient_id, NULL::text AS medication_code, NULL::timestamp AS prescribed_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      pr: `SELECT patient_id, code, performed_date, json_content AS j FROM (${un('procedure', 'patient_id, code, performed_date, json_content', `NULL::text AS patient_id, NULL::text AS code, NULL::timestamp AS performed_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      al: `SELECT patient_id, substance, reaction, severity, json_content AS j FROM (${un('allergy', 'patient_id, substance, reaction, severity, json_content', `NULL::text AS patient_id, NULL::text AS substance, NULL::text AS reaction, NULL::text AS severity, NULL::jsonb AS json_content`)}) u WHERE ${inP}`,
      im: `SELECT patient_id, vaccine_code AS code, occurrence_date, json_content AS j FROM (${un('immunization', 'patient_id, vaccine_code, occurrence_date, json_content', `NULL::text AS patient_id, NULL::text AS vaccine_code, NULL::timestamp AS occurrence_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}`
    };
    // Insurance (I3): coded by construction, so never enriched. A batch without the table gives an empty view.
    const cv = `SELECT patient_id, payer_type_code, payer_name, plan_name, status, period_start, period_end FROM (${un('coverage', 'patient_id, payer_type_code, payer_name, plan_name, status, period_start, period_end', `NULL::text AS patient_id, NULL::text AS payer_type_code, NULL::text AS payer_name, NULL::text AS plan_name, NULL::text AS status, NULL::date AS period_start, NULL::date AS period_end`)}) u WHERE ${inP}`;
    // A bare Claim whose ExplanationOfBenefit arrived in another upload chunk was stored too: count the ExplanationOfBenefit only.
    const clCols = 'patient_id, encounter_id, claim_type, status, outcome, service_start, billed_amount, allowed_amount, paid_amount, patient_amount, payer_type_code';
    const clParts = suffixes.filter(s => names.has(tbl('eob', s))).map(s => `SELECT ${clCols} FROM ${tbl('eob', s)} c WHERE c.fhir_resource_type <> 'Claim' OR NOT EXISTS (SELECT 1 FROM ${tbl('eob', s)} e WHERE e.patient_id = c.patient_id AND e.fhir_resource_type = 'ExplanationOfBenefit' AND regexp_replace(e.json_content #>> '{claim,reference}', '^(urn:uuid:|.*Claim/)', '') = substr(c.fhir_resource_id, 7))`);
    const cl = `SELECT ${clCols} FROM (${clParts.length ? clParts.join(' UNION ALL ') : `SELECT NULL::text AS patient_id, NULL::text AS encounter_id, NULL::text AS claim_type, NULL::text AS status, NULL::text AS outcome, NULL::timestamp AS service_start, NULL::numeric AS billed_amount, NULL::numeric AS allowed_amount, NULL::numeric AS paid_amount, NULL::numeric AS patient_amount, NULL::text AS payer_type_code WHERE false`}) u WHERE ${inP}`;
  // One row per patient_id even when the same id sits in several batches: duplicates would multiply joins
  const withSql = `WITH p AS (SELECT DISTINCT ON (patient_id) patient_id, gender, birth_date, pj FROM (${pParts.join(' UNION ALL ')}) pu ORDER BY patient_id),
    ${Object.entries(plain).map(([name, sql]) => `${name} AS (${sql})`).join(',\n    ')},
    en AS (SELECT patient_id, encounter_type AS cls, start_date, end_date, json_content AS j FROM (${un('encounter', 'patient_id, encounter_type, start_date, end_date, json_content', `NULL::text AS patient_id, NULL::text AS encounter_type, NULL::timestamp AS start_date, NULL::timestamp AS end_date, NULL::jsonb AS json_content`)}) u WHERE ${inP}),
    cv AS (${cv}),
    cl AS (${cl})`;
  // The as-of date is the latest clinical date in the data
  const d = (await db.query(`${withSql} SELECT to_char(GREATEST((SELECT max(effective_date) FROM ob), (SELECT max(start_date) FROM en), (SELECT max(onset_date) FROM dx), (SELECT max(prescribed_date) FROM rx), (SELECT max(performed_date) FROM pr)), 'YYYY-MM-DD') AS d, (SELECT count(*)::int FROM p) AS n`)).rows[0];
  const asOf = d.d || new Date().toISOString().slice(0, 10);
  return { with: `${withSql}, ref AS (SELECT '${asOf}'::date AS d)`, batches: suffixes, asOf, patients: d.n };
}

module.exports = { listTables, buildScope };
