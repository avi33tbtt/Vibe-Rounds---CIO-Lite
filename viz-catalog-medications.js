'use strict';
// Visualization templates, category D (blueprint nos. 45-56). Same definition format as viz-catalog-people.js.
// Medications are records such as prescriptions. The same record imported into two batches counts once.
const { filters } = require('./tpl-catalog-people');

const CATEGORY = 'Medications';
const CODES = 'Medication records at any time, by source code. Records without a code are left out. They are prescriptions or statements, not proof that a medicine was taken.';
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const NAME = `coalesce(j->'medicationCodeableConcept'->'coding'->0->>'display', j->'medicationCodeableConcept'->>'text')`;
const KEY = `coalesce(j->>'id', j::text)`;
const topParam = (n, max, label) => ({ type: 'integer', min: 1, max, default: n, label: label || 'How many medications to show' });
// the medications recorded for the most patients, as the step `best`
const best = t => `best AS (SELECT code_system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${NAME}) AS display, count(DISTINCT patient_id)::int AS total
  FROM rx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int)`;
const joined = 'rx JOIN best b ON b.code = btrim(rx.code) AND b.code_system IS NOT DISTINCT FROM rx.code_system';
// the most common diagnoses of the population, as the step `member`: one row per patient and diagnosis
const withDiagnoses = t => `${best(t)},
has AS (SELECT DISTINCT patient_id, btrim(code) AS code, code_system, coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text') AS name FROM dx WHERE code IS NOT NULL AND ${inPop}),
top_dx AS (SELECT code_system, code, mode() WITHIN GROUP (ORDER BY name) AS diagnosis, count(DISTINCT patient_id) AS n FROM has
  GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('diagnoses')))}::int),
member AS (SELECT DISTINCT h.patient_id, d.diagnosis FROM has h JOIN top_dx d ON d.code = h.code AND d.code_system IS NOT DISTINCT FROM h.code_system)`;
const AGE_BAND = `CASE WHEN p.age IS NULL THEN 'unknown' WHEN p.age < 18 THEN '0–17' WHEN p.age < 40 THEN '18–39' WHEN p.age < 65 THEN '40–64' ELSE '65+' END`;
// one row per patient and medication with the first and the latest prescribed date, as the step `span`
const spans = `span AS (SELECT patient_id, code_system, btrim(code) AS code, min(prescribed_date::date) AS first_day, max(prescribed_date::date) AS last_day
  FROM rx WHERE code IS NOT NULL AND prescribed_date IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3)`;
// counts of a whole number in 20 equal bins: from, to, count
const bins = (value, column) => `SELECT (floor(${value}::numeric / w.step) * w.step)::int AS from_${column}, (floor(${value}::numeric / w.step) * w.step + w.step)::int AS to_${column}, count(*)::int AS`;

const from = (number, id, title, template, mapping) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', source: { template }, mapping });
const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', unit: 'patients', grain: 'group',
  requires: ['patient', 'medication'], limitations: [CODES], params: { ...filters(), top: topParam(10, 40) }, ...def });
const dated = { requires: ['patient', { domain: 'medication', dates: true }], dates: true };

module.exports = [
  from(45, 'viz-top-medications', 'Most common medications', 'medication-frequency', { chart: 'bar', labels: ['display'], values: ['patients'], horizontal: true, valueTitle: 'Patients' }),
  own(46, 'viz-medication-share', 'Medication distribution', {
    description: 'Each of the most common medications as a share of all patient–medication pairs; the rest are added together as Other.', unit: 'patient–medication pairs',
    params: { ...filters(), top: topParam(7, 7) }, limitations: [CODES, 'A patient on several medications is counted once in each. The shares are not prevalence.'],
    english: 'What share of the recorded medications of {population}[, recorded as {gender}][, {age}] are the {top} most common ones?',
    ctes: t => `${best(t)},
pairs AS (SELECT DISTINCT patient_id, code_system, btrim(code) AS code FROM rx WHERE code IS NOT NULL AND ${inPop})`,
    sql: () => `SELECT coalesce(b.display, 'Other') AS medication, count(*)::int AS pairs
FROM pairs x LEFT JOIN best b ON b.code = x.code AND b.code_system IS NOT DISTINCT FROM x.code_system
GROUP BY b.code_system, b.code, b.display ORDER BY (b.code IS NULL), 2 DESC, 1`,
    mapping: { chart: 'donut', labels: ['medication'], values: ['pairs'] }
  }),
  own(47, 'viz-medication-time', 'Medication frequency over time', {
    ...dated, unit: 'records', params: { ...filters(), top: topParam(5, 8) },
    description: 'The number of records of each of the most common medications in each year.',
    limitations: [CODES, 'Counted by prescribed date. Undated records are left out of the lines. A year with no record of a medication is joined across.'],
    english: 'How often were the {top} most common medications recorded in each year for {population}[, recorded as {gender}][, {age}]?',
    ctes: best,
    sql: () => `SELECT to_char(rx.prescribed_date, 'YYYY') AS year, b.display AS medication, count(DISTINCT (rx.patient_id, ${KEY}))::int AS records
FROM ${joined} WHERE rx.prescribed_date IS NOT NULL AND rx.${inPop} GROUP BY 1, b.total, b.display ORDER BY 1, b.total DESC, 2`,
    mapping: { chart: 'line', labels: ['year'], group: 'medication', values: ['records'], valueTitle: 'Records' }
  }),
  own(48, 'viz-medication-duration', 'Medication duration distribution', {
    ...dated, unit: 'patient–medication pairs',
    description: 'For every patient and medication, the days from the first to the latest prescribed date, counted in 20 equal steps.',
    params: filters(), limitations: ['This is not how long the medicine was taken: refills, supply and stopping are not read. A medication recorded on one date only has 0 days.'],
    english: 'How many days are there from the first to the latest record of a medication for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `${spans},
w AS (SELECT greatest(ceil(max(last_day - first_day) / 20.0), 1)::int AS step FROM span)`,
    sql: () => `${bins('(last_day - first_day)', 'days')} pairs
FROM span CROSS JOIN w GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_days', 'to_days', 'pairs'], valueTitle: 'Days from first to latest record' }
  }),
  from(49, 'viz-medication-network', 'Medication combinations', 'medication-pairs', { chart: 'network', labels: ['medication_a', 'medication_b'], values: ['patients'], valueTitle: 'Patients with both' }),
  own(50, 'viz-medication-diagnosis', 'Medication by diagnosis', {
    requires: ['patient', 'medication', 'diagnosis'], params: { ...filters(), top: topParam(8, 30), diagnoses: topParam(5, 8, 'How many diagnoses') },
    description: 'Patients on each of the most common medications, split by the most common diagnoses of the population.',
    limitations: [CODES, 'A patient with several diagnoses is counted under each, so bars can add to more than the patients on the medication. A patient with none of those diagnoses is not shown. The diagnosis may be from another time than the medication.'],
    english: 'Which of the {diagnoses} most common diagnoses do patients on the {top} most common medications of {population}[, recorded as {gender}][, {age}] have?',
    ctes: withDiagnoses,
    sql: () => `SELECT b.display AS medication, m.diagnosis, count(DISTINCT rx.patient_id)::int AS patients
FROM ${joined} JOIN member m ON m.patient_id = rx.patient_id WHERE rx.${inPop} GROUP BY b.total, b.display, m.diagnosis ORDER BY b.total DESC, 1, 2`,
    mapping: { chart: 'bar', labels: ['medication'], group: 'diagnosis', values: ['patients'], stacked: true, horizontal: true, valueTitle: 'Patients' }
  }),
  own(51, 'viz-medication-age', 'Medication by age group', {
    params: { ...filters(), top: topParam(8, 30) }, description: 'Patients on each of the most common medications in four age groups: 0–17, 18–39, 40–64 and 65 and over.',
    limitations: [CODES, 'Age is at the latest clinical date in the data, not age at the prescription. A group with no patient shows 0.'],
    english: 'In which age groups are the patients on the {top} most common medications of {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${best(t)},
bands(rank, band) AS (VALUES (1, '0–17'), (2, '18–39'), (3, '40–64'), (4, '65+'), (5, 'unknown')),
counted AS (SELECT b.code_system, b.code, ${AGE_BAND} AS band, count(DISTINCT rx.patient_id)::int AS patients
  FROM ${joined} JOIN pop p ON p.patient_id = rx.patient_id GROUP BY 1, 2, 3)`,
    sql: () => `SELECT b.display AS medication, g.band AS age_group, coalesce(c.patients, 0) AS patients
FROM best b CROSS JOIN bands g LEFT JOIN counted c ON c.code = b.code AND c.code_system IS NOT DISTINCT FROM b.code_system AND c.band = g.band
WHERE g.band <> 'unknown' OR c.patients > 0 ORDER BY b.total DESC, 1, g.rank`,
    mapping: { chart: 'bar', labels: ['medication'], group: 'age_group', values: ['patients'], valueTitle: 'Patients' }
  }),
  own(52, 'viz-medication-gender', 'Medication by gender', {
    description: 'Patients on each of the most common medications, split by recorded gender.',
    english: 'How are the {top} most common medications of {population}[, recorded as {gender}][, {age}] split by gender?',
    ctes: best,
    sql: () => `SELECT b.display AS medication, coalesce(p.gender, 'unknown') AS gender, count(DISTINCT p.patient_id)::int AS patients
FROM ${joined} JOIN pop p ON p.patient_id = rx.patient_id GROUP BY b.total, b.display, p.gender ORDER BY b.total DESC, 1, 2`,
    mapping: { chart: 'bar', labels: ['medication'], group: 'gender', values: ['patients'], stacked: true, horizontal: true, valueTitle: 'Patients' }
  }),
  own(53, 'viz-medication-timeline', 'Medication initiation timeline', {
    ...dated, unit: 'medications', params: { ...filters(), top: topParam(15, 40) },
    description: 'For each of the most common medications, a bar from the earliest to the latest prescribed date in the data.',
    limitations: [CODES, 'The bar starts at the first record of the medication in the whole population, not at a patient’s start. Undated records are left out. A single date is drawn as one day.'],
    english: 'When was each of the {top} most common medications first and last recorded for {population}[, recorded as {gender}][, {age}]?',
    ctes: best,
    sql: () => `SELECT b.display AS medication, to_char(min(rx.prescribed_date), 'YYYY-MM-DD') AS first_recorded, to_char(max(rx.prescribed_date), 'YYYY-MM-DD') AS latest_recorded
FROM ${joined} WHERE rx.prescribed_date IS NOT NULL AND rx.${inPop} GROUP BY b.code_system, b.code, b.display, b.total ORDER BY min(rx.prescribed_date), b.total DESC, 1`,
    mapping: { chart: 'timeline', labels: ['medication'], values: ['first_recorded', 'latest_recorded'] }
  }),
  own(54, 'viz-medication-records', 'Medication records per patient', {
    unit: 'patients', params: filters(),
    description: 'How many medication records each patient has, counted in up to 20 equal steps. Patients with none are included.',
    limitations: ['Records without a code are counted here. Several records of one medicine count several times. A patient with no record has 0.'],
    english: 'How many medication records does each patient of {population}[, recorded as {gender}][, {age}] have?',
    ctes: () => `per AS (SELECT p.patient_id, count(DISTINCT ${KEY.replace(/\bj\b/g, 'r.j')}) AS records FROM pop p LEFT JOIN rx r ON r.patient_id = p.patient_id GROUP BY 1),
w AS (SELECT greatest(ceil((max(records) + 1) / 20.0), 1)::int AS step FROM per)`,
    sql: () => `${bins('records', 'records')} patients
FROM per CROSS JOIN w GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_records', 'to_records', 'patients'], valueTitle: 'Patients' }
  }),
  own(55, 'viz-medication-diagnosis-flow', 'Medication and diagnosis relationship', {
    requires: ['patient', 'medication', 'diagnosis'], params: { ...filters(), top: topParam(8, 20), diagnoses: topParam(6, 10, 'How many diagnoses') },
    description: 'Flows from the most common diagnoses to the most common medications; a band is as wide as the patients who have both.',
    limitations: [CODES, 'Both are recorded at any time. A flow does not show that the medicine treats the diagnosis, and a patient with several of each appears in several flows.'],
    english: 'How many patients of {population}[, recorded as {gender}][, {age}] have both one of the {diagnoses} most common diagnoses and one of the {top} most common medications?',
    ctes: withDiagnoses,
    sql: () => `SELECT m.diagnosis, b.display AS medication, count(DISTINCT rx.patient_id)::int AS patients
FROM ${joined} JOIN member m ON m.patient_id = rx.patient_id WHERE rx.${inPop} GROUP BY m.diagnosis, b.total, b.display ORDER BY 3 DESC, 1, 2`,
    mapping: { chart: 'sankey', labels: ['diagnosis', 'medication'], values: ['patients'], valueTitle: 'Patients' }
  }),
  own(56, 'viz-medication-completeness', 'Medication data completeness', {
    ...dated, unit: 'percent of records', params: filters(), description: 'The share of medication records that have a code, a name, a date, a status and a dosage.',
    limitations: ['Every record counts once, with or without a code. A dosage counts when the record has a dosage entry, whatever it says.'],
    english: 'How complete are the medication records of {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `recs AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, name, prescribed_date, status, dose FROM (
  SELECT patient_id, btrim(code) AS code, ${NAME} AS name, prescribed_date, j->>'status' AS status, coalesce(j->'dosage', j->'dosageInstruction') AS dose, ${KEY} AS k
  FROM rx WHERE ${inPop}) s ORDER BY patient_id, k)`,
    sql: () => `SELECT 'Code' AS field, round(100.0 * count(nullif(code, '')) / nullif(count(*), 0), 1) AS percent FROM recs
UNION ALL SELECT 'Name', round(100.0 * count(nullif(btrim(name), '')) / nullif(count(*), 0), 1) FROM recs
UNION ALL SELECT 'Date', round(100.0 * count(prescribed_date) / nullif(count(*), 0), 1) FROM recs
UNION ALL SELECT 'Status', round(100.0 * count(nullif(status, '')) / nullif(count(*), 0), 1) FROM recs
UNION ALL SELECT 'Dosage', round(100.0 * count(dose) / nullif(count(*), 0), 1) FROM recs`,
    mapping: { chart: 'bar', labels: ['field'], values: ['percent'], horizontal: true, valueTitle: 'Percent of medication records' }
  })
];
