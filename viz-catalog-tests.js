'use strict';
// Visualization templates, category C part 1 (blueprint nos. 25-34). Same definition format as viz-catalog-people.js.
// One test in one unit at a time: units are never mixed. The same record in two batches counts once.
const { filters } = require('./tpl-catalog-people');
const abnormal = require('./tpl-catalog-ranges').find(d => d.id === 'abnormal-results');

const CATEGORY = 'Tests';
const EVERY = 'Results without a number are left out. Every result counts once, so a patient with several results counts several times.';
const example = abnormal.example;
const chosen = () => ({ ...filters(), measure: abnormal.params.measure, unit: abnormal.params.unit });
// the step `obs`: one row per patient and result of the chosen test and unit
const results = (t, dated) => {
  const m = t.param('measure');
  return `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, value${dated ? ', effective_date' : ''} FROM (
  SELECT patient_id, value${dated ? ', effective_date' : ''}, coalesce(j->>'id', concat_ws('|', value::text${dated ? ', effective_date::text' : ''})) AS k FROM ob
  WHERE btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text
    AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL${dated ? ' AND effective_date IS NOT NULL' : ''}
    AND patient_id IN (SELECT patient_id FROM pop)) s ORDER BY patient_id, k)`;
};
const q = p => `round((percentile_cont(${p}) WITHIN GROUP (ORDER BY value))::numeric, 2)`;
const boxOf = (low, high) => `${low} AS lowest, ${q(0.25)} AS p25, ${q(0.5)} AS median, ${q(0.75)} AS p75, ${high} AS highest`;
const BOX = ['lowest', 'p25', 'median', 'p75', 'highest'];
const BANDS = `CASE WHEN p.age IS NULL THEN 'unknown' ELSE (p.age / 10 * 10)::text || '–' || (p.age / 10 * 10 + 9)::text END`;

const from = (number, id, title, template, mapping) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', source: { template }, mapping });
const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', unit: 'results', grain: 'group',
  requires: ['patient', 'observation'], limitations: [EVERY], params: chosen(), example, ...def });
const dated = { requires: ['patient', { domain: 'observation', dates: true }], dates: true };
// high / low / normal against the reference ranges: the steps of the abnormal-results analytics template
const judged = { dates: true, ctes: abnormal.ctes, limitations: abnormal.limitations.slice(0, 1) };

module.exports = [
  from(25, 'viz-test-distribution', 'Test result distribution', 'test-value-distribution', { chart: 'histogram', values: ['from_value', 'to_value', 'tests'], valueTitle: 'Result' }),
  from(26, 'viz-test-frequency', 'Test result frequency', 'test-frequency', { chart: 'bar', labels: ['display'], values: ['tests'], horizontal: true, valueTitle: 'Results' }),
  own(27, 'viz-test-mean-median', 'Test mean and median', {
    description: 'Headline figures for one test: patients, results, mean, median, lowest and highest.',
    english: 'What are the mean and median {measure} results in {unit} among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => results(t),
    sql: () => `SELECT count(DISTINCT patient_id)::int AS patients, count(*)::int AS results, round(avg(value), 2) AS mean, ${q(0.5)} AS median,
  min(value) AS lowest, max(value) AS highest FROM obs HAVING count(*) > 0`,
    mapping: { chart: 'kpi', values: ['patients', 'results', 'mean', 'median', 'lowest', 'highest'] }
  }),
  from(28, 'viz-test-trend', 'Test result over time', 'test-trend', { chart: 'line', labels: ['period'], values: ['mean', 'median'], valueTitle: 'Result' }),
  own(29, 'viz-test-by-patient', 'Test result by patient', {
    ...dated, description: 'One line for each of the patients with the most results of a test (up to 8). Patients are numbered, not named, and no patient id is shown.',
    limitations: [EVERY, 'Only the patients with the most results are drawn, so they are not typical. Several results in one period are shown as their mean.', 'A line across a gap does not show what happened in it.'],
    params: { ...chosen(), top: { type: 'integer', min: 1, max: 8, default: 5, label: 'How many patients' }, interval: { type: 'choice', options: ['month', 'quarter', 'year'], default: 'quarter', label: 'One point per' } },
    english: 'How did {measure} in {unit} change in each {interval} for the {top} {population}[, recorded as {gender}][, {age}] with the most results?',
    ctes: t => `${results(t, true)},
most AS (SELECT patient_id, row_number() OVER (ORDER BY count(*) DESC, patient_id) AS n FROM obs GROUP BY patient_id ORDER BY n LIMIT ${t.bind(Number(t.param('top')))}::int)`,
    sql: t => { const f = t.bind({ month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' }[t.param('interval') || 'quarter']); return `SELECT to_char(effective_date, ${f}::text) AS period, 'Patient ' || n AS patient, round(avg(value), 2) AS result
FROM obs JOIN most USING (patient_id) GROUP BY 1, n ORDER BY 1, n`; },
    mapping: { chart: 'line', labels: ['period'], group: 'patient', values: ['result'], valueTitle: 'Result' }
  }),
  from(30, 'viz-test-by-gender', 'Test result by gender', 'test-percentiles', { chart: 'box', labels: ['gender'], values: BOX, valueTitle: 'Result' }),
  own(31, 'viz-test-by-age', 'Test result by age group', {
    description: 'The spread of one test’s results in each 10-year age band: lowest, quartiles, median and highest.',
    limitations: [EVERY, 'Age is at the latest clinical date in the data, not at the time of the test.'],
    english: 'How do {measure} results in {unit} differ by age group among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => results(t),
    sql: () => `SELECT ${BANDS} AS age_band, ${boxOf('min(value)', 'max(value)')}, count(*)::int AS results
FROM obs JOIN pop p USING (patient_id) GROUP BY 1 ORDER BY min(p.age) NULLS LAST`,
    mapping: { chart: 'box', labels: ['age_band'], values: BOX, valueTitle: 'Result' }
  }),
  own(32, 'viz-test-flags', 'Normal / high / low distribution', {
    ...judged, description: 'Results judged against the reference ranges, as stacked counts for each recorded gender.',
    english: 'How many {measure} results in {unit} are normal, high or low by gender among {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(pop.gender, 'unknown') AS gender, result_flag, count(*)::int AS results
FROM judged JOIN pop USING (patient_id) GROUP BY 1, 2 ORDER BY 1, 2`,
    mapping: { chart: 'bar', labels: ['gender'], group: 'result_flag', values: ['results'], stacked: true, valueTitle: 'Results' }
  }),
  own(33, 'viz-test-abnormal', 'Abnormal result proportion', {
    ...judged, description: 'The share of results outside the reference range (high, low or flagged abnormal), within it, and not judged.',
    english: 'What share of {measure} results in {unit} are abnormal among {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT CASE WHEN result_flag IN ('high', 'low', 'abnormal') THEN 'abnormal' ELSE result_flag END AS outcome, count(*)::int AS results
FROM judged GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'donut', labels: ['outcome'], values: ['results'] }
  }),
  own(34, 'viz-test-percentile-box', 'Test result percentile distribution', {
    ...dated, description: 'The percentiles of one test’s results in each year: the box is the 25th to 75th, the line the median, the whiskers the 5th and 95th.',
    limitations: [EVERY, 'The whiskers are the 5th and 95th percentiles, not the lowest and highest results. Different patients may be tested in different years.'],
    english: 'What are the percentiles of {measure} results in {unit} in each year among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => results(t, true),
    sql: () => `SELECT to_char(effective_date, 'YYYY') AS year, ${boxOf(q(0.05), q(0.95))}, count(*)::int AS results
FROM obs GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'box', labels: ['year'], values: BOX, valueTitle: 'Result' }
  })
];
