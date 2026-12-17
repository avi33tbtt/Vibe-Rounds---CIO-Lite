'use strict';
// Analytics templates, round 2 (blueprint §10 families 2, 6, 9 to 11, 13, 16 and 19): counts per patient, breakdowns of a
// diagnosis, trends of new diagnoses and encounters, result statistics and change, and time between events.
// Same definition format as the others. The same record imported into two batches of a group counts once.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const KEY = `coalesce(j->>'id', j::text)`;
const share = total => `round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM ${total}), 0), 1)`;
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const concept = (domain, label) => ({ type: 'concept', domain, required: true, label });
const diagnosis = { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' };
const measure = { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' };
const test = () => ({ measure: concept('observation', 'Test'), unit: { type: 'value', required: true, source: 'observation-units', for: 'measure', label: 'Unit' } });
// one row per patient and result, for one test in one unit
const results = (t, dated) => `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, value${dated ? ', effective_date' : ''} FROM (
  SELECT patient_id, value${dated ? ', effective_date' : ''}, coalesce(j->>'id', concat_ws('|', value::text${dated ? ', effective_date::text' : ''})) AS k FROM ob
  WHERE ${is(t, 'measure')} AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL${dated ? ' AND effective_date IS NOT NULL' : ''} AND ${inPop}) s ORDER BY patient_id, k)`;

// how many patients have 0, 1, 2 ... distinct items
const perPatient = ({ id, title, category, domain, view, item, what, limitations }) => ({
  id, version: 1, title, category, limitations,
  description: `How many patients have 0, 1, 2 ... ${what} recorded.`,
  unit: 'patients', denominator: 'Percentages are of all the patients in the population, including those with none recorded.', grain: 'group',
  requires: ['patient', domain], params: filters(),
  english: `How many ${what} do {population}[, recorded as {gender}][, {age}] have recorded?`,
  ctes: () => `per AS (SELECT pop.patient_id, count(DISTINCT x.item)::int AS items FROM pop
  LEFT JOIN (SELECT patient_id, ${item} AS item FROM ${view} WHERE ${inPop}) x USING (patient_id) GROUP BY 1)`,
  sql: () => `SELECT items AS number_recorded, count(DISTINCT patient_id)::int AS patients, ${share('pop')} AS percent FROM per GROUP BY 1 ORDER BY 1`
});

// new patients / records per month, quarter or year
const FORMATS = { month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' };
const interval = () => ({ type: 'choice', options: Object.keys(FORMATS), default: 'month', label: 'One row per' });
const bucket = (t, col) => `to_char(${col}, ${t.bind(FORMATS[t.param('interval') || 'month'])}::text)`;

module.exports = [
  perPatient({ id: 'diagnoses-per-patient', title: 'Number of diagnoses per patient (multimorbidity)', category: 'Diagnoses', domain: 'diagnosis', view: 'dx',
    item: `CASE WHEN code IS NOT NULL THEN concat_ws('|', code_system, btrim(code)) END`, what: 'different diagnosis codes',
    limitations: ['Counts codes, not diseases: two codes for one condition count twice, and acute and resolved conditions are included.'] }),
  perPatient({ id: 'medications-per-patient', title: 'Number of medications per patient (polypharmacy)', category: 'Medications', domain: 'medication', view: 'rx',
    item: 'btrim(code)', what: 'different medication codes',
    limitations: ['Counts codes recorded at any time, not medicines taken together. It is not a measure of current polypharmacy.'] }),
  {
    id: 'diagnosis-by-age-gender', version: 1, title: 'Diagnosis by age band and gender', category: 'Diagnoses',
    description: 'For one diagnosis, how many patients in each age band and recorded gender have it, and what share of that group they are.',
    limitations: ['Age is today’s age in the data, not age at diagnosis. A share of recorded diagnoses is not a population prevalence.'],
    unit: 'patients', denominator: 'Each percentage is of the patients in that age band and gender.', grain: 'group', requires: ['patient', 'diagnosis'],
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis') }, example: { diagnosis },
    english: 'What share of {population}[, recorded as {gender}][, {age}] in each age band and gender have a recorded diagnosis of {diagnosis}?',
    ctes: t => `has AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis')})`,
    sql: () => `SELECT CASE WHEN age IS NULL THEN 'unknown' WHEN age >= 80 THEN '80+' ELSE (age / 10 * 10)::text || '-' || (age / 10 * 10 + 9)::text END AS age_band,
  coalesce(gender, 'unknown') AS gender, count(DISTINCT has.patient_id)::int AS with_diagnosis, count(DISTINCT pop.patient_id)::int AS patients,
  round(100.0 * count(DISTINCT has.patient_id) / count(DISTINCT pop.patient_id), 1) AS percent
FROM pop LEFT JOIN has ON has.patient_id = pop.patient_id GROUP BY 1, 2 ORDER BY 1, 2`
  },
  {
    id: 'new-diagnosis-trend', version: 1, title: 'First recorded diagnosis over time', category: 'Diagnoses',
    description: 'For one diagnosis, how many patients had it recorded for the first time in each month, quarter or year.',
    limitations: ['The first date in this data is not necessarily the true onset, so this is not an incidence rate. Undated diagnoses are left out.'],
    unit: 'patients', grain: 'group', requires: ['patient', { domain: 'diagnosis', dates: true }], dates: true,
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis'), interval: interval() }, example: { diagnosis },
    english: 'In each {interval}, how many {population}[, recorded as {gender}][, {age}] had {diagnosis} recorded for the first time?',
    ctes: t => `first AS (SELECT patient_id, min(onset_date) AS day FROM dx WHERE ${is(t, 'diagnosis')} AND onset_date IS NOT NULL AND ${inPop} GROUP BY 1)`,
    sql: t => `SELECT ${bucket(t, 'day')} AS period, count(DISTINCT patient_id)::int AS patients FROM first GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'encounter-trend', version: 1, title: 'Encounters over time', category: 'Encounters',
    description: 'The number of encounters and patients seen in each month, quarter or year, by encounter type.',
    limitations: ['Encounters without a start date are left out. A change can reflect what was imported, not service demand.'],
    unit: 'encounters', grain: 'group', requires: ['patient', { domain: 'encounter', dates: true }], dates: true,
    params: { ...filters(), interval: interval() },
    english: 'How many encounters did {population}[, recorded as {gender}][, {age}] have in each {interval}?',
    ctes: () => `enc AS (SELECT DISTINCT ON (patient_id, ${KEY}) patient_id, cls, start_date FROM en WHERE start_date IS NOT NULL AND ${inPop} ORDER BY patient_id, ${KEY})`,
    sql: t => `SELECT ${bucket(t, 'start_date')} AS period, coalesce(cls, 'unknown') AS type, count(DISTINCT patient_id)::int AS patients, count(*)::int AS encounters FROM enc GROUP BY 1, 2 ORDER BY 1, 2`
  },
  {
    id: 'encounters-per-patient', version: 1, title: 'Number of encounters per patient', category: 'Encounters',
    description: 'How many patients had 0, 1, 2 ... encounters recorded.',
    limitations: ['All encounter types together, at any time.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population, including those with none recorded.', grain: 'group',
    requires: ['patient', 'encounter'], params: filters(),
    english: 'How many encounters do {population}[, recorded as {gender}][, {age}] have recorded?',
    ctes: () => `per AS (SELECT pop.patient_id, count(DISTINCT x.k)::int AS encounters FROM pop
  LEFT JOIN (SELECT patient_id, ${KEY} AS k FROM en WHERE ${inPop}) x USING (patient_id) GROUP BY 1)`,
    sql: () => `SELECT encounters AS number_recorded, count(DISTINCT patient_id)::int AS patients, ${share('pop')} AS percent FROM per GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'test-percentiles', version: 1, title: 'Summary statistics of a test result', category: 'Tests',
    description: 'Lowest, quartiles, median, highest, mean and standard deviation of one test in one unit, by recorded gender.',
    limitations: ['Every result counts once, so patients tested often weigh more.'],
    unit: 'patients', grain: 'group', requires: ['patient', 'observation'], params: { ...filters(), ...test() }, example: { measure, unit: '%' },
    english: 'What are the summary statistics of {measure} results in {unit} among {population}[, recorded as {gender}][, {age}], by gender?',
    ctes: t => results(t),
    sql: () => `SELECT coalesce(gender, 'unknown') AS gender, count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests, min(value) AS lowest,
  round((percentile_cont(0.25) WITHIN GROUP (ORDER BY value))::numeric, 2) AS p25, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY value))::numeric, 2) AS median,
  round((percentile_cont(0.75) WITHIN GROUP (ORDER BY value))::numeric, 2) AS p75, max(value) AS highest, round(avg(value), 2) AS mean, round(stddev_samp(value), 2) AS std_dev
FROM obs JOIN pop USING (patient_id) GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'test-first-last-change', version: 1, title: 'Change from first to latest result', category: 'Tests',
    description: 'For patients with results on at least two dates, whether the latest is higher, lower or the same as the first, and by how much on average.',
    limitations: ['Higher or lower is not better or worse. The time between the two results differs between patients. With several results on one date, their mean is used.'],
    unit: 'patients', denominator: 'Percentages are of patients with results on at least two dates.', grain: 'group',
    requires: ['patient', { domain: 'observation', dates: true }], dates: true, params: { ...filters(), ...test() }, example: { measure, unit: '%' },
    english: 'How did {measure} in {unit} change from the first to the latest result among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${results(t, true)},
daily AS (SELECT patient_id, effective_date::date AS day, avg(value) AS value FROM obs GROUP BY 1, 2),
ends AS (SELECT patient_id, (array_agg(value ORDER BY day DESC))[1] - (array_agg(value ORDER BY day))[1] AS change FROM daily GROUP BY 1 HAVING count(*) > 1)`,
    sql: () => `SELECT CASE WHEN change > 0 THEN 'higher' WHEN change < 0 THEN 'lower' ELSE 'same' END AS direction, count(DISTINCT patient_id)::int AS patients,
  ${share('ends')} AS percent, round(avg(change), 2) AS mean_change
FROM ends GROUP BY 1 ORDER BY 1`
  },
  ...[['diagnosis-to-medication', 'Time from diagnosis to medication', 'medication', 'rx', 'prescribed_date', 'Medication'],
    ['diagnosis-to-test', 'Time from diagnosis to a test', 'observation', 'ob', 'effective_date', 'Test']].map(([id, title, domain, view, date, label]) => ({
    id, version: 1, title, category: 'Care timing',
    description: `For patients with a dated diagnosis, how long until the first record of the chosen ${label.toLowerCase()} on or after it.`,
    limitations: ['Starts at the first dated diagnosis in this data. Records before it are ignored. "None recorded" does not mean it was not done, and follow-up time differs between patients.'],
    unit: 'patients', denominator: 'Percentages are of patients with a dated record of the diagnosis.', grain: 'group',
    requires: ['patient', { domain: 'diagnosis', dates: true }, { domain, dates: true }], dates: true,
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis'), item: concept(domain, label) },
    example: { diagnosis, item: domain === 'observation' ? measure : { domain, system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '860975', display: 'Metformin' } },
    english: `How long after the first recorded {diagnosis} did {population}[, recorded as {gender}][, {age}] first have {item} recorded?`,
    ctes: t => `first AS (SELECT patient_id, min(onset_date)::date AS start FROM dx WHERE ${is(t, 'diagnosis')} AND onset_date IS NOT NULL AND ${inPop} GROUP BY 1),
gap AS (SELECT f.patient_id, min(x.day) - f.start AS days FROM first f
  LEFT JOIN (SELECT patient_id, ${date}::date AS day FROM ${view} WHERE ${is(t, 'item')}) x ON x.patient_id = f.patient_id AND x.day >= f.start
  GROUP BY f.patient_id, f.start)`,
    sql: () => `SELECT CASE WHEN days IS NULL THEN '6 none recorded' WHEN days = 0 THEN '1 same day' WHEN days <= 30 THEN '2 1-30 days' WHEN days <= 90 THEN '3 31-90 days'
    WHEN days <= 365 THEN '4 91-365 days' ELSE '5 over a year' END AS time_to_first, count(DISTINCT patient_id)::int AS patients, ${share('gap')} AS percent
FROM gap GROUP BY 1 ORDER BY 1`
  }))
];
