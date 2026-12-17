'use strict';
// Visualization templates, category C (blueprint nos. 25-44). Same definition format as viz-catalog-people.js.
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
  requires: ['patient', 'observation'], limitations: [EVERY], params: chosen(), ...(def.params && !def.params.measure ? {} : { example }), ...def });
const dated = { requires: ['patient', { domain: 'observation', dates: true }], dates: true };
// high / low / normal against the reference ranges: the steps of the abnormal-results analytics template
const judged = { dates: true, ctes: abnormal.ctes, limitations: abnormal.limitations.slice(0, 1) };

const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const topParam = (n, max, label) => ({ type: 'integer', min: 1, max, default: n, label });
// templates over many tests: one row per patient and record, then the most recorded tests as the step `best`
const every = (t, dated) => `every_test AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, value, unit, name${dated ? ', effective_date' : ''} FROM (
  SELECT patient_id, btrim(code) AS code, coalesce(code_system, '') AS code_system, value, btrim(unit) AS unit, ${NAME} AS name${dated ? ', effective_date' : ''},
    coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit${dated ? ', effective_date::text' : ''})) AS k
  FROM ob WHERE code IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k),
best AS (SELECT code_system, code, mode() WITHIN GROUP (ORDER BY name) AS test, count(*) AS n FROM every_test
  GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int)`;
const matched = 'every_test e JOIN best b ON b.code = e.code AND b.code_system = e.code_system';
const many = (top, label, max) => ({ ...filters(), top: topParam(top, max, label) });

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
  }),
  own(35, 'viz-test-range', 'Test result range', {
    ...dated, description: 'Lowest, median and highest result of one test in each year.',
    english: 'What is the range of {measure} results in {unit} in each year among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => results(t, true),
    sql: () => `SELECT to_char(effective_date, 'YYYY') AS year, min(value) AS lowest, ${q(0.5)} AS median, max(value) AS highest FROM obs GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'range', labels: ['year'], values: ['lowest', 'median', 'highest'], valueTitle: 'Result' }
  }),
  own(36, 'viz-test-density', 'Test result density', {
    description: 'The share of results around each value, over 30 equal steps from the lowest to the highest, smoothed across neighbouring steps.',
    limitations: [EVERY, 'The curve is a smoothed histogram (a 3-step average), not a fitted distribution.'],
    english: 'Where do {measure} results in {unit} concentrate among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${results(t)},
ends AS (SELECT min(value) AS lo, greatest(max(value) - min(value), 1) / 30.0 AS step, count(*) AS n FROM obs HAVING count(*) > 0),
counted AS (SELECT least(floor((value - lo) / step)::int, 29) AS i, count(*) AS c FROM obs CROSS JOIN ends GROUP BY 1),
grid AS (SELECT g.i, coalesce(c.c, 0) AS c FROM ends CROSS JOIN generate_series(0, 29) AS g(i) LEFT JOIN counted c ON c.i = g.i)`,
    sql: () => `SELECT round(lo + (i + 0.5) * step, 2)::text AS result, round(100.0 * avg(c) OVER (ORDER BY i ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING) / n, 2) AS percent_of_results
FROM grid CROSS JOIN ends ORDER BY i`,
    mapping: { chart: 'area', labels: ['result'], values: ['percent_of_results'], valueTitle: 'Percent of results' }
  }),
  own(37, 'viz-test-volume-time', 'Test result frequency over time', {
    ...dated, params: many(5, 'How many tests', 7), description: 'The number of results of the most recorded tests in each year or quarter, stacked.',
    limitations: ['Records without a test code or date are left out.'],
    english: 'How many results of the {top} most recorded tests did {population}[, recorded as {gender}][, {age}] have over time?',
    ctes: t => every(t, true),
    sql: () => `SELECT to_char(e.effective_date, 'YYYY') AS year, b.test, count(*)::int AS results FROM ${matched}
WHERE e.effective_date IS NOT NULL GROUP BY 1, b.test ORDER BY 1, 2`,
    mapping: { chart: 'area', labels: ['year'], group: 'test', values: ['results'], valueTitle: 'Results' }
  }),
  own(38, 'viz-test-ordering', 'Test ordering frequency', {
    ...dated, params: many(15, 'How many tests', 40), unit: 'patient-days', description: 'On how many patient-days each test was recorded. Several results of a test on one day count once.',
    limitations: ['Orders are not in the data: a day with a result stands for an order. Records without a test code or date are left out.'],
    english: 'How often were the {top} most common tests done for {population}[, recorded as {gender}][, {age}]?',
    ctes: t => every(t, true),
    sql: () => `SELECT b.test, count(DISTINCT (e.patient_id, e.effective_date::date))::int AS times_done FROM ${matched}
WHERE e.effective_date IS NOT NULL GROUP BY b.code_system, b.code, b.test ORDER BY 2 DESC, 1`,
    mapping: { chart: 'bar', labels: ['test'], values: ['times_done'], valueTitle: 'Times done' }
  }),
  own(39, 'viz-test-by-diagnosis', 'Test results by diagnosis', {
    requires: ['patient', 'observation', 'diagnosis'], params: { ...chosen(), top: topParam(8, 20, 'How many diagnoses') },
    description: 'The spread of one test’s results among patients with each of the most common diagnoses in those tested.',
    limitations: [EVERY, 'A patient with several diagnoses is in several boxes. The diagnosis may be from another time than the result, and a difference does not show a cause.'],
    english: 'How do {measure} results in {unit} differ across the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${results(t)},
has AS (SELECT DISTINCT patient_id, btrim(code) AS code, code_system, ${NAME} AS name FROM dx WHERE code IS NOT NULL AND patient_id IN (SELECT patient_id FROM obs)),
best AS (SELECT code_system, code, mode() WITHIN GROUP (ORDER BY name) AS diagnosis, count(DISTINCT patient_id) AS n FROM has
  GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int),
member AS (SELECT DISTINCT h.patient_id, b.diagnosis FROM has h JOIN best b ON b.code = h.code AND b.code_system IS NOT DISTINCT FROM h.code_system)`,
    sql: () => `SELECT diagnosis, ${boxOf('min(value)', 'max(value)')}, count(*)::int AS results FROM obs JOIN member USING (patient_id) GROUP BY 1 ORDER BY count(*) DESC, 1`,
    mapping: { chart: 'box', labels: ['diagnosis'], values: BOX, valueTitle: 'Result' }
  }),
  own(40, 'viz-test-by-visit', 'Test results by encounter type', {
    ...dated, requires: ['patient', { domain: 'observation', dates: true }, 'encounter'], description: 'Mean and median of one test’s results by the kind of visit on the same day.',
    limitations: [EVERY, 'A result is matched to a visit by patient and date, not by a recorded link. A result on a day with two kinds of visit counts in both.'],
    english: 'How do {measure} results in {unit} differ by encounter type among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${results(t, true)},
visits AS (SELECT DISTINCT patient_id, start_date::date AS day, btrim(cls) AS kind FROM en WHERE start_date IS NOT NULL)`,
    sql: () => `SELECT coalesce(v.kind, 'no visit that day') AS encounter_type, round(avg(value), 2) AS mean, ${q(0.5)} AS median, count(*)::int AS results
FROM obs o LEFT JOIN visits v ON v.patient_id = o.patient_id AND v.day = o.effective_date::date GROUP BY 1 ORDER BY 4 DESC, 1`,
    mapping: { chart: 'bar', labels: ['encounter_type'], values: ['mean', 'median'], valueTitle: 'Result' }
  }),
  own(41, 'viz-test-multiples', 'Multiple tests comparison', {
    ...dated, params: many(6, 'How many tests', 8), description: 'The yearly median of each of the most recorded tests, one small chart per test with its own scale.',
    limitations: ['Each test is shown in its most used unit; results in other units are left out. Different patients may be tested in different years.'],
    english: 'How did the {top} most recorded tests of {population}[, recorded as {gender}][, {age}] change by year?',
    ctes: t => `${every(t, true)},
yearly AS (SELECT to_char(e.effective_date, 'YYYY') AS year, b.code_system, b.code, b.test, b.n AS total, e.unit, count(*) AS results, ${q(0.5)} AS median
  FROM ${matched} WHERE e.value IS NOT NULL AND e.effective_date IS NOT NULL GROUP BY 1, 2, 3, 4, 5, 6),
sized AS (SELECT *, sum(results) OVER (PARTITION BY code_system, code, unit) AS in_unit FROM yearly),
ranked AS (SELECT *, first_value(unit) OVER (PARTITION BY code_system, code ORDER BY in_unit DESC, unit) AS main_unit FROM sized)`,
    sql: () => `SELECT year, test || coalesce(' (' || unit || ')', '') AS test, median FROM ranked WHERE unit IS NOT DISTINCT FROM main_unit ORDER BY year, total DESC, 2`,
    mapping: { chart: 'multiples', labels: ['year'], group: 'test', values: ['median'] }
  }),
  own(42, 'viz-test-correlation', 'Test result correlation', {
    ...dated, unit: 'patient-days', description: 'Pairs of two tests recorded for the same patient on the same day, one point per pair.',
    params: { ...chosen(), measure_b: { type: 'concept', domain: 'observation', required: true, label: 'Second test' },
      unit_b: { type: 'value', required: true, source: 'observation-units', for: 'measure_b', label: 'Unit of the second test' } },
    example: { ...example, measure_b: { domain: 'observation', system: 'http://loinc.org', code: '2339-0', display: 'Glucose' }, unit_b: 'mg/dL' },
    limitations: ['Several results on one day are averaged. At most 2,000 pairs are drawn. A pattern does not show that one causes the other.'],
    english: 'How do {measure} in {unit} and {measure_b} in {unit_b} go together among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => {
      const day = (key, unitKey) => { const m = t.param(key); return `SELECT patient_id, effective_date::date AS day, avg(value) AS value FROM ob
  WHERE btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text
    AND btrim(unit) = ${t.bind(t.param(unitKey))}::text AND value IS NOT NULL AND effective_date IS NOT NULL AND ${inPop} GROUP BY 1, 2`; };
      return `first_test AS (${day('measure', 'unit')}),\nsecond_test AS (${day('measure_b', 'unit_b')})`;
    },
    sql: () => `SELECT round(a.value, 2) AS first_result, round(b.value, 2) AS second_result FROM first_test a JOIN second_test b USING (patient_id, day)
ORDER BY a.day, a.patient_id LIMIT 2000`,
    mapping: { chart: 'scatter', values: ['first_result', 'second_result'] }
  }),
  own(43, 'viz-test-vs-range', 'Test result versus reference range', {
    ...judged, description: 'The median result for each recorded gender against the reference range most often applied to it.',
    limitations: [abnormal.limitations[0], 'The band is the range used most often for that group; other results in the group may have been judged against another one.'],
    english: 'How does the median {measure} in {unit} compare with its reference range among {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(pop.gender, 'unknown') AS gender, ${q(0.5)} AS median,
  round(mode() WITHIN GROUP (ORDER BY best.low), 2) AS range_low, round(mode() WITHIN GROUP (ORDER BY best.high), 2) AS range_high
FROM res LEFT JOIN best ON best.n = res.n JOIN pop ON pop.patient_id = res.patient_id GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'bullet', labels: ['gender'], values: ['median', 'range_low', 'range_high'], valueTitle: 'Result' }
  }),
  own(44, 'viz-test-completeness', 'Test result completeness', {
    ...dated, params: many(12, 'How many tests', 30), unit: 'percent of results', description: 'For the most recorded tests, the share of results with a number, a unit, a date and a name.',
    limitations: ['Records without a test code are left out altogether.'],
    english: 'How complete are the results of the {top} most recorded tests of {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${every(t, true)},
tally AS (SELECT b.test, b.n, count(*)::numeric AS total, count(e.value) AS with_value, count(nullif(e.unit, '')) AS with_unit, count(e.effective_date) AS with_date,
  count(nullif(e.name, '')) AS with_name FROM ${matched} GROUP BY b.code_system, b.code, b.test, b.n)`,
    sql: () => `SELECT field, test, percent FROM (SELECT 'Number' AS field, test, n, round(100.0 * with_value / total, 1) AS percent FROM tally
UNION ALL SELECT 'Unit', test, n, round(100.0 * with_unit / total, 1) FROM tally
UNION ALL SELECT 'Date', test, n, round(100.0 * with_date / total, 1) FROM tally
UNION ALL SELECT 'Name', test, n, round(100.0 * with_name / total, 1) FROM tally) x ORDER BY n DESC, test, field`,
    mapping: { chart: 'heatmap', labels: ['field'], group: 'test', values: ['percent'], valueTitle: 'Percent' }
  })
];
