'use strict';
// Visualization templates, category B (blueprint nos. 13-24). Same definition format as viz-catalog-people.js.
const { filters } = require('./tpl-catalog-people');

const CATEGORY = 'Diagnoses';
const CODES = 'Recorded diagnoses at any time, by source code. Records without a code are left out, and the same condition under two code systems is listed twice.';
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const KEY = `coalesce(j->>'id', j::text)`;
const topParam = (n, max) => ({ type: 'integer', min: 1, max, default: n, label: 'How many diagnoses to show' });
// the diagnoses recorded for the most patients, as the step `best`
const best = t => `best AS (SELECT code_system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${NAME}) AS display, count(DISTINCT patient_id)::int AS total
  FROM dx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int)`;
const joined = 'dx JOIN best b ON b.code = btrim(dx.code) AND b.code_system IS NOT DISTINCT FROM dx.code_system';
const AGE_BAND = `CASE WHEN p.age IS NULL THEN 'unknown' ELSE (p.age / 10 * 10)::text || '–' || (p.age / 10 * 10 + 9)::text END`;

const from = (number, id, title, template, mapping) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', source: { template }, mapping });
const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', unit: 'patients', grain: 'group',
  requires: ['patient', 'diagnosis'], limitations: [CODES], params: filters(), ...def });
const dated = { requires: ['patient', { domain: 'diagnosis', dates: true }], dates: true };

module.exports = [
  from(13, 'viz-top-diagnoses', 'Most common diagnoses', 'diagnosis-frequency', { chart: 'bar', labels: ['display'], values: ['patients'], horizontal: true }),
  own(14, 'viz-diagnosis-records', 'Diagnosis frequency', {
    description: 'How many times each of the most common diagnoses is recorded. One patient can have several records.', unit: 'records',
    params: { ...filters(), top: topParam(15, 40) },
    english: 'How often are the {top} most common diagnoses recorded for {population}[, recorded as {gender}][, {age}]?',
    ctes: best,
    sql: () => `SELECT b.display, count(DISTINCT ${KEY})::int AS records FROM ${joined} WHERE ${inPop} GROUP BY b.code_system, b.code, b.display ORDER BY 2 DESC, 1`,
    mapping: { chart: 'bar', labels: ['display'], values: ['records'] }
  }),
  from(15, 'viz-prevalence', 'Diagnosis prevalence', 'diagnosis-frequency', { chart: 'kpibar', labels: ['display'], values: ['percent'], valueTitle: 'Percent of patients' }),
  own(16, 'viz-diagnosis-gender', 'Diagnosis distribution by gender', {
    description: 'Patients with each of the most common diagnoses, split by recorded gender.', params: { ...filters(), top: topParam(10, 40) },
    english: 'How are the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}] split by gender?',
    ctes: best,
    sql: () => `SELECT b.display, coalesce(p.gender, 'unknown') AS gender, count(DISTINCT p.patient_id)::int AS patients
FROM ${joined} JOIN pop p ON p.patient_id = dx.patient_id GROUP BY b.total, b.display, p.gender ORDER BY b.total DESC, 1, 2`,
    mapping: { chart: 'bar', labels: ['display'], group: 'gender', values: ['patients'], stacked: true, horizontal: true, valueTitle: 'Patients' }
  }),
  own(17, 'viz-diagnosis-age', 'Diagnosis distribution by age group', {
    description: 'Patients with each of the most common diagnoses in each 10-year age band.', params: { ...filters(), top: topParam(10, 30) },
    limitations: [CODES, 'Age is at the latest clinical date in the data, not age at diagnosis. A blank cell means no patient recorded.'],
    english: 'In which age bands are the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}]?',
    ctes: best,
    sql: () => `SELECT ${AGE_BAND} AS age_band, b.display, count(DISTINCT p.patient_id)::int AS patients
FROM ${joined} JOIN pop p ON p.patient_id = dx.patient_id GROUP BY 1, b.total, b.display ORDER BY min(p.age) NULLS LAST, b.total DESC, 2`,
    mapping: { chart: 'heatmap', labels: ['age_band'], group: 'display', values: ['patients'], valueTitle: 'Patients' }
  }),
  from(18, 'viz-diagnosis-age-gender', 'Diagnosis distribution by age and gender', 'diagnosis-by-age-gender', { chart: 'bar', labels: ['age_band'], group: 'gender', values: ['with_diagnosis'], valueTitle: 'Patients' }),
  own(19, 'viz-diagnosis-share', 'Diagnosis proportion', {
    description: 'Each of the most common diagnoses as a share of all patient–diagnosis pairs; the rest are added together as Other.', unit: 'patient–diagnosis pairs',
    params: { ...filters(), top: topParam(7, 7) }, limitations: [CODES, 'A patient with several diagnoses is counted once in each. The shares are not prevalence.'],
    english: 'What share of the recorded diagnoses of {population}[, recorded as {gender}][, {age}] are the {top} most common ones?',
    ctes: t => `${best(t)},
pairs AS (SELECT DISTINCT patient_id, code_system, btrim(code) AS code FROM dx WHERE code IS NOT NULL AND ${inPop})`,
    sql: () => `SELECT coalesce(b.display, 'Other') AS diagnosis, count(*)::int AS pairs
FROM pairs x LEFT JOIN best b ON b.code = x.code AND b.code_system IS NOT DISTINCT FROM x.code_system
GROUP BY b.code_system, b.code, b.display ORDER BY (b.code IS NULL), 2 DESC, 1`,
    mapping: { chart: 'donut', labels: ['diagnosis'], values: ['pairs'] }
  }),
  own(20, 'viz-diagnosis-rank', 'Diagnosis rank distribution', {
    description: 'The most common diagnoses numbered by the number of patients.', params: { ...filters(), top: topParam(20, 40) },
    english: 'How do the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}] rank?',
    ctes: best,
    sql: () => `SELECT rank() OVER (ORDER BY total DESC)::text || '. ' || coalesce(display, code) AS ranked, total AS patients FROM best ORDER BY total DESC, 1`,
    mapping: { chart: 'bar', labels: ['ranked'], values: ['patients'], horizontal: true }
  }),
  own(21, 'viz-diagnosis-trend', 'Diagnosis frequency over time', {
    ...dated, description: 'Diagnosis records of all kinds by onset month, quarter or year.', unit: 'records',
    limitations: [CODES, 'This counts records by onset date, not new cases. Undated records are left out.'],
    params: { ...filters(), interval: { type: 'choice', options: ['month', 'quarter', 'year'], default: 'year', label: 'One point per' } },
    english: 'How many diagnoses were recorded for {population}[, recorded as {gender}][, {age}] in each {interval}?',
    sql: t => { const f = t.bind({ month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' }[t.param('interval') || 'year']); return `SELECT to_char(onset_date, ${f}::text) AS period, count(DISTINCT ${KEY})::int AS records
FROM dx WHERE code IS NOT NULL AND onset_date IS NOT NULL AND ${inPop} GROUP BY 1 ORDER BY 1`; },
    mapping: { chart: 'line', labels: ['period'], values: ['records'] }
  }),
  own(22, 'viz-onset-age', 'Diagnosis onset distribution', {
    ...dated, description: 'The age of the patient at the onset of each diagnosis record, in 5-year steps.', unit: 'records',
    limitations: [CODES, 'The recorded onset is not necessarily when the illness began. Records with no onset or birth date are left out.'],
    english: 'At what ages were diagnoses first dated for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `onsets AS (SELECT DISTINCT ${KEY} AS k, date_part('year', age(dx.onset_date, p.birth_date))::int AS at_age
  FROM dx JOIN pop p ON p.patient_id = dx.patient_id WHERE dx.code IS NOT NULL AND dx.onset_date >= p.birth_date)`,
    sql: () => `SELECT at_age / 5 * 5 AS from_age, at_age / 5 * 5 + 5 AS to_age, count(*)::int AS records FROM onsets GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_age', 'to_age', 'records'], valueTitle: 'Age at onset (years)' }
  }),
  from(23, 'viz-diagnoses-per-patient', 'Diagnosis count per patient', 'diagnoses-per-patient', { chart: 'bar', labels: ['number_recorded'], values: ['patients'], valueTitle: 'Patients' }),
  own(24, 'viz-diagnosis-completeness', 'Diagnosis data completeness', {
    ...dated, description: 'The share of diagnosis records with a code, a name and an onset date.', unit: 'percent of records', limitations: ['Only code, name and onset date are checked.'],
    english: 'How complete are the diagnosis records of {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `rec AS (SELECT DISTINCT ON (k) k, code, name, onset_date FROM (SELECT ${KEY} AS k, code, ${NAME} AS name, onset_date FROM dx WHERE ${inPop}) s ORDER BY k),
tally AS (SELECT count(*)::numeric AS n, count(nullif(btrim(code), '')) AS coded, count(nullif(btrim(name), '')) AS named, count(onset_date) AS with_date FROM rec)`,
    sql: () => `SELECT 'Code' AS field, round(100.0 * coded / nullif(n, 0), 1) AS percent FROM tally
UNION ALL SELECT 'Name', round(100.0 * named / nullif(n, 0), 1) FROM tally
UNION ALL SELECT 'Onset date', round(100.0 * with_date / nullif(n, 0), 1) FROM tally`,
    mapping: { chart: 'bar', labels: ['field'], values: ['percent'], valueTitle: 'Percent recorded' }
  })
];
