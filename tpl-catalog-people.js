'use strict';
// Analytics templates about the patients themselves (blueprint §11, nos. 1 to 4). A definition is used by tpl-spec.js
// (params), tpl-english.js (english, unit, denominator) and tpl-compile.js (sql). The gender and age filters are applied by
// the compiler.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});

// Age bands: whole years at the as-of date, in bands of band_size years (0–9, 10–19 ...). Patients with no birth date are
// shown as "unknown", never put in a band. The width is bound as a value, like every other choice.
const bandParam = () => ({ type: 'choice', options: ['5', '10', '20'], default: '10', label: 'Age band width (years)', labels: { 5: '5-year', 10: '10-year', 20: '20-year' } });
const band = n => `CASE WHEN age IS NULL THEN 'unknown' ELSE (age / ${n} * ${n})::text || '–' || (age / ${n} * ${n} + ${n} - 1)::text END`;

module.exports = [
  {
    id: 'patient-count', version: 1, limitations: ['Counts patients in the imported data only.'], title: 'Patient count', category: 'Population',
    description: 'How many patients are in the chosen population, optionally limited by recorded gender and age.',
    unit: 'patients', grain: 'patient', requires: ['patient'], params: filters(),
    english: 'How many {population} are there[, recorded as {gender}][, {age}]?',
    sql: () => 'SELECT count(DISTINCT patient_id)::int AS patients FROM pop'
  },
  {
    id: 'gender-distribution', version: 1, limitations: ['Gender is as recorded in the data; missing is shown as unknown.'], title: 'Patients by gender', category: 'Demographics',
    description: 'The number and share of patients for each recorded gender.',
    unit: 'patients', denominator: 'Percentages are of all the patients counted.', grain: 'group', requires: ['patient'], params: filters(),
    english: 'What is the gender distribution of {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(gender, 'unknown') AS gender, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM pop GROUP BY 1 ORDER BY 2 DESC, 1`
  },
  {
    id: 'age-distribution', version: 1, limitations: ['Age is at the latest clinical date in the data, not today.'], title: 'Age distribution', category: 'Demographics',
    description: 'The number and share of patients in each age band, by whole years of age at the latest date in the data. Patients with no birth date are shown as unknown.',
    unit: 'patients', denominator: 'Percentages are of all the patients counted, including those with no birth date.', grain: 'group',
    requires: [{ domain: 'patient', dates: true }],
    params: { ...filters(), band_size: bandParam() },
    english: 'What is the age distribution of {population}[, recorded as {gender}][, {age}], in {band_size} age bands?',
    sql: t => { const n = t.bind(Number(t.param('band_size') || 10)) + '::int'; return `SELECT ${band(n)} AS age_band, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM pop GROUP BY 1 ORDER BY min(age) NULLS LAST`; }
  },
  {
    id: 'age-band-by-gender', version: 1, limitations: ['Age is at the latest clinical date in the data, not today.'], title: 'Patients by age band and gender', category: 'Demographics',
    description: 'The number of patients in each age band for each recorded gender. Patients with no birth date are shown as unknown.',
    unit: 'patients', grain: 'group', requires: [{ domain: 'patient', dates: true }],
    params: { ...filters(), band_size: bandParam() },
    english: 'How many {population} are there in each age band and recorded gender[, recorded as {gender}][, {age}], in {band_size} age bands?',
    sql: t => { const n = t.bind(Number(t.param('band_size') || 10)) + '::int'; return `SELECT ${band(n)} AS age_band, coalesce(gender, 'unknown') AS gender, count(DISTINCT patient_id)::int AS patients
FROM pop GROUP BY 1, 2 ORDER BY min(age) NULLS LAST, 2`; }
  }
];

module.exports.filters = filters;
