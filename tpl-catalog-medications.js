'use strict';
// Medication templates (task P02; blueprint §10 family 13). Same definition format as the others. Views rx and dx.
// The same record imported into two batches of a group counts once.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const NAME = `coalesce(j->'medicationCodeableConcept'->'coding'->0->>'display', j->'medicationCodeableConcept'->>'text')`;
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const medication = { type: 'concept', domain: 'medication', required: true, label: 'Medication' };
const metformin = { domain: 'medication', system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '860975', display: 'Metformin' };
const top = label => ({ type: 'integer', min: 1, max: 200, default: 20, label });
const FORMATS = { month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' };
// one row per patient and record of the chosen medication, dated records only
const dated = t => `med AS (SELECT DISTINCT ON (patient_id, k) patient_id, prescribed_date::date AS day FROM (
  SELECT patient_id, prescribed_date, coalesce(j->>'id', j::text) AS k FROM rx WHERE ${is(t, 'medication')} AND prescribed_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k)`;
const needsDates = ['patient', { domain: 'medication', dates: true }];

module.exports = [
  {
    id: 'medication-trend', version: 1, title: 'A medication over time', category: 'Medications',
    description: 'For one medication, the number of records and patients in each month, quarter or year.',
    limitations: ['Counts records by prescribed date, not medicine taken. Undated records are left out. Periods with none are not listed.'],
    unit: 'records', grain: 'group', requires: needsDates, dates: true,
    params: { ...filters(), medication, interval: { type: 'choice', options: Object.keys(FORMATS), default: 'month', label: 'One row per' } },
    example: { medication: metformin },
    english: 'How often was {medication} recorded in each {interval} for {population}[, recorded as {gender}][, {age}]?',
    ctes: dated,
    sql: t => `SELECT to_char(day, ${t.bind(FORMATS[t.param('interval') || 'month'])}::text) AS period, count(DISTINCT patient_id)::int AS patients, count(*)::int AS records FROM med GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'medication-pairs', version: 1, title: 'Medications recorded together', category: 'Medications',
    description: 'The pairs of medications recorded for the same patient, most common first.',
    limitations: ['Both recorded at any time, not necessarily taken together. This is not an interaction check.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population.', grain: 'group', requires: ['patient', 'medication'],
    params: { ...filters(), top: top('How many pairs to show') },
    english: 'What are the {top} most common pairs of medications recorded for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `med AS (SELECT patient_id, btrim(code) AS code, code_system, concat_ws('|', code_system, btrim(code)) AS k, max(${NAME}) AS name
  FROM rx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3),
pairs AS (SELECT a.patient_id, a.code_system AS system_a, a.code AS code_a, a.name AS name_a, b.code_system AS system_b, b.code AS code_b, b.name AS name_b
  FROM med a JOIN med b ON a.patient_id = b.patient_id AND a.k < b.k)`,
    sql: t => `SELECT system_a, code_a, max(name_a) AS medication_a, system_b, code_b, max(name_b) AS medication_b, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1) AS percent
FROM pairs GROUP BY system_a, code_a, system_b, code_b ORDER BY 7 DESC, 2, 5, 1, 4 LIMIT ${t.bind(t.param('top'))}::int`
  },
  {
    id: 'medications-with-without-diagnosis', version: 1, title: 'Medications with and without a diagnosis', category: 'Medications',
    description: 'For the most common medications, the share of patients with the diagnosis and of patients without it who have each one recorded.',
    limitations: ['A difference does not show that the medicine treats or causes the diagnosis. The groups are not matched. "Without" means not recorded.'],
    unit: 'patients', denominator: 'Each percentage is of its own group.', grain: 'group', requires: ['patient', 'medication', 'diagnosis'],
    params: { ...filters(), diagnosis: { type: 'concept', domain: 'diagnosis', required: true, label: 'Diagnosis' }, top: top('How many medications to show') },
    example: { diagnosis: { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' } },
    english: 'For the {top} most common medications, what share of {population}[, recorded as {gender}][, {age}] with and without a recorded diagnosis of {diagnosis} have each one?',
    ctes: t => `has AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis')}),
med AS (SELECT patient_id, btrim(code) AS code, code_system, max(${NAME}) AS name FROM rx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3),
size AS (SELECT count(*) FILTER (WHERE patient_id IN (SELECT patient_id FROM has)) AS w, count(*) FILTER (WHERE patient_id NOT IN (SELECT patient_id FROM has)) AS wo FROM pop)`,
    sql: t => `SELECT code_system AS system, code, max(name) AS medication, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) FILTER (WHERE patient_id IN (SELECT patient_id FROM has)) / nullif((SELECT w FROM size), 0), 1) AS percent_with,
  round(100.0 * count(DISTINCT patient_id) FILTER (WHERE patient_id NOT IN (SELECT patient_id FROM has)) / nullif((SELECT wo FROM size), 0), 1) AS percent_without
FROM med GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int`
  },
  {
    id: 'medication-duration', version: 1, title: 'Time on record for a medication', category: 'Medications',
    description: 'For one medication, the time from each patient’s first to latest prescribed date.',
    limitations: ['This is not how long the medicine was taken: refills, supply and stopping are not read.'],
    unit: 'patients', denominator: 'Percentages are of patients with a dated record of the medication.', grain: 'group', requires: needsDates, dates: true,
    params: { ...filters(), medication }, example: { medication: metformin },
    english: 'How long is it from the first to the latest record of {medication} for {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${dated(t)},
span AS (SELECT patient_id, max(day) - min(day) AS days FROM med GROUP BY 1)`,
    sql: () => `SELECT CASE WHEN days = 0 THEN '1 one date only' WHEN days <= 30 THEN '2 1-30 days' WHEN days <= 90 THEN '3 31-90 days' WHEN days <= 365 THEN '4 91-365 days' ELSE '5 over a year' END AS time_on_record,
  count(DISTINCT patient_id)::int AS patients, round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM span), 0), 1) AS percent
FROM span GROUP BY 1 ORDER BY 1`
  }
];
