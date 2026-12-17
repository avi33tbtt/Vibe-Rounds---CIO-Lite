'use strict';
// Visualization templates, category A (blueprint nos. 1-12). A definition either draws an analytics template
// (source.template, with any fixed settings) or carries its own query in the same shape as an analytics definition
// (params, english, sql). mapping: chart = the chart type, labels / values = result columns.
const { filters } = require('./tpl-catalog-people');

module.exports = [
  {
    id: 'viz-gender-count', number: 2, version: 1, title: 'Patient count by gender', category: 'Population and demographics',
    family: 'cartesian', source: { template: 'gender-distribution' }, mapping: { chart: 'donut', labels: ['gender'], values: ['patients'] }
  },
  {
    id: 'viz-birth-year', number: 9, version: 1, title: 'Patients by birth year', category: 'Population and demographics',
    family: 'cartesian', description: 'The number of patients born in each year. Patients with no birth date are shown as unknown.',
    limitations: ['Counts patients in the imported data only.'], unit: 'patients', grain: 'group', requires: [{ domain: 'patient', dates: true }],
    params: filters(), english: 'How many {population} were born in each year[, recorded as {gender}][, {age}]?',
    sql: () => `SELECT coalesce(to_char(birth_date, 'YYYY'), 'unknown') AS birth_year, count(DISTINCT patient_id)::int AS patients
FROM pop GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'bar', labels: ['birth_year'], values: ['patients'] }
  }
];
