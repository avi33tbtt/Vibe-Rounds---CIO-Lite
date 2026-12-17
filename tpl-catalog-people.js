'use strict';
// Analytics templates about the patients themselves (blueprint §11, nos. 1 and 2). A definition is used by tpl-spec.js
// (params), tpl-english.js (english, unit, denominator) and tpl-compile.js (sql). The gender and age filters are applied by
// the compiler.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});

module.exports = [
  {
    id: 'patient-count', version: 1, title: 'Patient count', category: 'Population',
    description: 'How many patients are in the chosen population, optionally limited by recorded gender and age.',
    unit: 'patients', grain: 'patient', requires: ['patient'], params: filters(),
    english: 'How many {population} are there[, recorded as {gender}][, {age}]?',
    sql: () => 'SELECT count(DISTINCT patient_id)::int AS patients FROM pop'
  },
  {
    id: 'gender-distribution', version: 1, title: 'Patients by gender', category: 'Demographics',
    description: 'The number and share of patients for each recorded gender.',
    unit: 'patients', denominator: 'Percentages are of all the patients counted.', grain: 'group', requires: ['patient'], params: filters(),
    english: 'What is the gender distribution of {population}[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(gender, 'unknown') AS gender, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM pop GROUP BY 1 ORDER BY 2 DESC, 1`
  }
];
