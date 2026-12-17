'use strict';
// Visualization templates, category A (blueprint nos. 1-12). A definition either draws an analytics template
// (source.template, with any fixed settings) or carries its own query in the same shape as an analytics definition
// (params, english, sql). mapping: chart = the chart type, labels / values = result columns.
const { filters } = require('./tpl-catalog-people');

const CATEGORY = 'Population and demographics';
const NOTE = 'Counts patients in the imported data only.';
const AGE_NOTE = 'Age is at the latest clinical date in the data, not today.';
const band = (col, n) => `CASE WHEN ${col} IS NULL THEN 'unknown' ELSE (${col} / ${n} * ${n})::text || '–' || (${col} / ${n} * ${n} + ${n} - 1)::text END`;
const bandParam = () => ({ type: 'choice', options: ['5', '10', '20'], default: '10', label: 'Age band width (years)', labels: { 5: '5-year', 10: '10-year', 20: '20-year' } });
const width = t => t.bind(Number(t.param('band_size') || 10)) + '::int';
// a chart over an analytics template
const from = (number, id, title, template, mapping) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', source: { template }, mapping });
// a chart with its own query
const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', unit: 'patients', grain: 'group',
  requires: [{ domain: 'patient', dates: true }], limitations: [NOTE, AGE_NOTE], params: filters(), ...def });

module.exports = [
  from(1, 'viz-patient-count', 'Total patient count', 'patient-count', { chart: 'kpi', values: ['patients'] }),
  {
    id: 'viz-gender-count', number: 2, version: 1, title: 'Patient count by gender', category: 'Population and demographics',
    family: 'cartesian', source: { template: 'gender-distribution' }, mapping: { chart: 'donut', labels: ['gender'], values: ['patients'] }
  },
  own(3, 'viz-age-histogram', 'Patient age distribution', {
    description: 'Patients in each 5-year step of age. Patients with no birth date are left out.',
    english: 'How are the ages of {population}[, recorded as {gender}][, {age}] spread?',
    sql: () => `SELECT age / 5 * 5 AS from_age, age / 5 * 5 + 5 AS to_age, count(DISTINCT patient_id)::int AS patients
FROM pop WHERE age IS NOT NULL GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_age', 'to_age', 'patients'], valueTitle: 'Age (years)' }
  }),
  from(4, 'viz-age-groups', 'Age-group distribution', 'age-distribution', { chart: 'bar', labels: ['age_band'], values: ['patients'] }),
  from(5, 'viz-age-by-gender', 'Age group by gender', 'age-band-by-gender', { chart: 'bar', labels: ['age_band'], group: 'gender', values: ['patients'] }),
  own(6, 'viz-gender-proportion', 'Gender proportion', {
    description: 'The share of patients for each recorded gender, as one bar adding to 100%.', limitations: [NOTE], requires: ['patient'],
    english: 'What share of {population}[, recorded as {gender}][, {age}] has each recorded gender?',
    sql: () => `SELECT 'Patients' AS whole, coalesce(gender, 'unknown') AS gender,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM pop GROUP BY 2 ORDER BY 3 DESC, 2`,
    mapping: { chart: 'bar', labels: ['whole'], group: 'gender', values: ['percent'], stacked: true, horizontal: true }
  }),
  own(7, 'viz-demographic-summary', 'Patient demographic summary', {
    description: 'Headline counts: patients, recorded gender, median age and missing birth dates.',
    english: 'What are the headline demographics of {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT count(DISTINCT patient_id)::int AS patients,
  count(DISTINCT patient_id) FILTER (WHERE lower(gender) = 'female')::int AS female,
  count(DISTINCT patient_id) FILTER (WHERE lower(gender) = 'male')::int AS male,
  count(DISTINCT patient_id) FILTER (WHERE gender IS NULL OR lower(gender) NOT IN ('female', 'male'))::int AS other_or_unknown,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY age) AS median_age,
  count(DISTINCT patient_id) FILTER (WHERE birth_date IS NULL)::int AS no_birth_date
FROM pop`,
    mapping: { chart: 'kpi', values: ['patients', 'female', 'male', 'other_or_unknown', 'median_age', 'no_birth_date'] }
  }),
  own(8, 'viz-age-pyramid', 'Patient age pyramid', {
    description: 'Male and female patients in each age band, side by side around zero.',
    limitations: [NOTE, AGE_NOTE, 'Patients with another or unknown gender, or no birth date, are not drawn.'],
    params: { ...filters(), band_size: bandParam() },
    english: 'What is the age pyramid of {population}[, recorded as {gender}][, {age}], in {band_size} age bands?',
    sql: t => { const n = width(t); return `SELECT ${band('age', n)} AS age_band,
  count(DISTINCT patient_id) FILTER (WHERE lower(gender) = 'male')::int AS male,
  count(DISTINCT patient_id) FILTER (WHERE lower(gender) = 'female')::int AS female
FROM pop WHERE age IS NOT NULL AND lower(gender) IN ('male', 'female') GROUP BY 1 ORDER BY min(age)`; },
    mapping: { chart: 'pyramid', labels: ['age_band'], values: ['male', 'female'], valueTitle: 'Patients' }
  }),
  {
    id: 'viz-birth-year', number: 9, version: 1, title: 'Patients by birth year', category: 'Population and demographics',
    family: 'cartesian', description: 'The number of patients born in each year. Patients with no birth date are shown as unknown.',
    limitations: ['Counts patients in the imported data only.'], unit: 'patients', grain: 'group', requires: [{ domain: 'patient', dates: true }],
    params: filters(), english: 'How many {population} were born in each year[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(to_char(birth_date, 'YYYY'), 'unknown') AS birth_year, count(DISTINCT patient_id)::int AS patients
FROM pop GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'bar', labels: ['birth_year'], values: ['patients'] }
  },
  from(10, 'viz-composition', 'Population composition', 'age-band-by-gender', { chart: 'treemap', labels: ['gender', 'age_band'], values: ['patients'] }),
  own(11, 'viz-completeness', 'Demographic data completeness', {
    description: 'The share of patients with a recorded gender and a birth date.', requires: ['patient'], limitations: [NOTE, 'Only gender and birth date are checked.'], unit: 'percent of patients',
    english: 'How complete are the demographics of {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT 'Gender' AS field, round(100.0 * count(DISTINCT patient_id) FILTER (WHERE lower(gender) NOT IN ('', 'unknown')) / nullif(count(DISTINCT patient_id), 0), 1) AS percent FROM pop
UNION ALL
SELECT 'Birth date', round(100.0 * count(DISTINCT patient_id) FILTER (WHERE birth_date IS NOT NULL) / nullif(count(DISTINCT patient_id), 0), 1) FROM pop`,
    mapping: { chart: 'bar', labels: ['field'], values: ['percent'], horizontal: true, valueTitle: 'Percent recorded' }
  }),
  own(12, 'viz-demographic-grid', 'Patients by two demographic dimensions', {
    description: 'Patients by recorded gender against age band or decade of birth.',
    params: { ...filters(), dimension: { type: 'choice', options: ['age', 'birth_decade'], default: 'age', label: 'Compare gender with', labels: { age: 'age band', birth_decade: 'decade of birth' } } },
    english: 'How are {population}[, recorded as {gender}][, {age}] spread across recorded gender and {dimension}?',
    sql: t => { const col = t.param('dimension') === 'birth_decade' ? `coalesce((date_part('year', birth_date)::int / 10 * 10)::text || 's', 'unknown')` : band('age', 10);
      return `SELECT ${col} AS grouping, coalesce(gender, 'unknown') AS gender, count(DISTINCT patient_id)::int AS patients
FROM pop GROUP BY 1, 2 ORDER BY min(birth_date) ${t.param('dimension') === 'birth_decade' ? 'ASC' : 'DESC'} NULLS LAST, 2`; },
    mapping: { chart: 'heatmap', labels: ['grouping'], group: 'gender', values: ['patients'] }
  })
];
