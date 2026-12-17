'use strict';
// Visualization templates, category H part 1 (blueprint nos. 104-111): trends. Same definition format as
// viz-catalog-people.js. Records without a date are left out; a record imported twice counts once. Periods end on the
// latest clinical date in the data, and a month or week with no record is shown as 0, not skipped.
const { filters } = require('./tpl-catalog-people');
const abnormal = require('./tpl-catalog-ranges').find(d => d.id === 'abnormal-results');

const CATEGORY = 'Temporal and trends';
const NOTE = 'Counts the records imported, by their date. The first and latest periods may be partial, and a rise or fall can come from how data was recorded or imported.';
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const WHO = 'for {population}[, recorded as {gender}][, {age}] over the last {months} months';
const months = (n = 36) => ({ type: 'integer', min: 3, max: 120, default: n, label: 'Months to show' });
const top = { type: 'integer', min: 1, max: 8, default: 5, label: 'How many lines to show' };

// as the step `cal`: every month of the period
const calendar = t => `cal AS (SELECT to_char(m, 'YYYY-MM') AS month FROM generate_series(
  date_trunc('month', (SELECT d FROM ref)::timestamp) - ((${t.bind(Number(t.param('months')))}::int - 1) * interval '1 month'),
  date_trunc('month', (SELECT d FROM ref)::timestamp), interval '1 month') m)`;
// as the step `ev`: one row per patient and record, with its month and code
const events = (view, date, code = 'NULL::text', system = 'NULL::text', name = 'NULL::text') => `ev AS (SELECT DISTINCT patient_id, coalesce(j->>'id', j::text) AS k, to_char(${date}, 'YYYY-MM') AS month,
  ${code} AS code, ${system} AS code_system, ${name} AS name FROM ${view}
  WHERE ${date} IS NOT NULL AND ${date}::date <= (SELECT d FROM ref) AND ${inPop})`;
const coded = (view, date, concept) => events(view, date, 'btrim(code)', 'code_system', `coalesce(j->'${concept}'->'coding'->0->>'display', j->'${concept}'->>'text')`);
// as the step `best`: the codes with the most records inside the period
const best = t => `best AS (SELECT code_system, code, coalesce(max(name), code) AS name, count(*) AS total FROM ev
  WHERE code IS NOT NULL AND month IN (SELECT month FROM cal) GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int),
named AS (SELECT code_system, code, total, CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END AS label FROM best)`;

const perMonth = column => () => `SELECT cal.month, count(ev.k)::int AS ${column} FROM cal LEFT JOIN ev ON ev.month = cal.month GROUP BY 1 ORDER BY 1`;
const perMonthAndCode = column => () => `SELECT cal.month, n.label AS ${column}, count(ev.k)::int AS records
FROM cal CROSS JOIN named n LEFT JOIN ev ON ev.month = cal.month AND ev.code = n.code AND ev.code_system IS NOT DISTINCT FROM n.code_system
GROUP BY cal.month, n.total, n.label ORDER BY 1, n.total DESC, 2`;

const own = (number, id, title, domain, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'temporal', unit: 'records', grain: 'group', dates: true,
  requires: ['patient', { domain, dates: true }], ...def, limitations: [NOTE, ...(def.limitations || [])], params: { ...filters(), months: months(), ...def.params } });
const line = (labels, values, valueTitle, group) => ({ chart: 'line', labels: [labels], values: [values], valueTitle, ...(group ? { group } : {}) });

module.exports = [
  own(104, 'viz-trend-activity', 'Monthly patient activity', 'encounter', {
    description: 'The number of patients with at least one encounter in each month.', unit: 'patients',
    english: `How many patients had an encounter in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${events('en', 'start_date')}`,
    sql: () => `SELECT cal.month, count(DISTINCT ev.patient_id)::int AS patients FROM cal LEFT JOIN ev ON ev.month = cal.month GROUP BY 1 ORDER BY 1`,
    mapping: line('month', 'patients', 'Patients')
  }),
  own(105, 'viz-trend-diagnoses', 'Monthly diagnosis trends', 'diagnosis', {
    description: 'Diagnosis records by onset month, for the most recorded diagnoses of the period.', params: { top },
    english: `How many records of the {top} most common diagnoses started in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${coded('dx', 'onset_date', 'code')},\n${best(t)}`,
    sql: perMonthAndCode('diagnosis'), mapping: line('month', 'records', 'Records', 'diagnosis')
  }),
  own(106, 'viz-trend-season', 'Seasonal diagnosis distribution', 'diagnosis', {
    description: 'Diagnosis records by month of the year, with all years of the period added together.', params: { months: months(60), top },
    limitations: ['A period that is not a whole number of years counts some months of the year more often. Choose a multiple of 12. This is not a test for seasonality.'],
    english: `In which months of the year did the {top} most common diagnoses start ${WHO}?`,
    ctes: t => `${calendar(t)},\n${coded('dx', 'onset_date', 'code')},\n${best(t)},
season AS (SELECT n, to_char(make_date(2000, n, 1), 'Mon') AS month_of_year FROM generate_series(1, 12) n)`,
    sql: () => `SELECT s.month_of_year, b.label AS diagnosis, count(ev.k)::int AS records
FROM season s CROSS JOIN named b LEFT JOIN ev ON right(ev.month, 2)::int = s.n AND ev.month IN (SELECT month FROM cal) AND ev.code = b.code AND ev.code_system IS NOT DISTINCT FROM b.code_system
GROUP BY s.n, s.month_of_year, b.total, b.label ORDER BY s.n, b.total DESC, 2`,
    mapping: line('month_of_year', 'records', 'Records', 'diagnosis')
  }),
  { id: 'viz-trend-weekly', number: 107, version: 1, title: 'Weekly encounter trends', category: CATEGORY, family: 'temporal', unit: 'encounters', grain: 'group', dates: true,
    requires: ['patient', { domain: 'encounter', dates: true }], limitations: [NOTE, 'Weeks start on Monday.'],
    description: 'Encounters in each week.', params: { ...filters(), weeks: { type: 'integer', min: 4, max: 260, default: 104, label: 'Weeks to show' } },
    english: 'How many encounters were recorded in each week for {population}[, recorded as {gender}][, {age}] over the last {weeks} weeks?',
    ctes: t => `cal AS (SELECT w::date AS week FROM generate_series(date_trunc('week', (SELECT d FROM ref)::timestamp) - ((${t.bind(Number(t.param('weeks')))}::int - 1) * interval '1 week'),
  date_trunc('week', (SELECT d FROM ref)::timestamp), interval '1 week') w),
ev AS (SELECT DISTINCT patient_id, coalesce(j->>'id', j::text) AS k, date_trunc('week', start_date)::date AS week FROM en
  WHERE start_date IS NOT NULL AND start_date::date <= (SELECT d FROM ref) AND ${inPop})`,
    sql: () => `SELECT to_char(cal.week, 'YYYY-MM-DD') AS week_starting, count(ev.k)::int AS encounters FROM cal LEFT JOIN ev ON ev.week = cal.week GROUP BY cal.week ORDER BY cal.week`,
    mapping: line('week_starting', 'encounters', 'Encounters') },
  own(108, 'viz-trend-medications', 'Monthly medication trends', 'medication', {
    description: 'Medication records by prescribed month, stacked for the most recorded medications of the period.', params: { top },
    limitations: ['Prescriptions and statements, not proof that a medicine was taken. Medications outside the chosen number are not drawn.'],
    english: `How many records of the {top} most common medications were there in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${coded('rx', 'prescribed_date', 'medicationCodeableConcept')},\n${best(t)}`,
    sql: perMonthAndCode('medication'), mapping: { ...line('month', 'records', 'Records', 'medication'), chart: 'area' }
  }),
  own(109, 'viz-trend-procedures', 'Procedure trends', 'procedure', {
    description: 'Procedures in each month.',
    english: `How many procedures were recorded in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${events('pr', 'performed_date')}`,
    sql: perMonth('procedures'), mapping: line('month', 'procedures', 'Procedures')
  }),
  own(110, 'viz-trend-testing', 'Laboratory testing trends', 'observation', {
    description: 'Test results (observations) recorded in each month.',
    limitations: ['All observations count, vital signs included.'],
    english: `How many test results were recorded in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${events('ob', 'effective_date')}`,
    sql: perMonth('results'), mapping: line('month', 'results', 'Results')
  }),
  { ...own(111, 'viz-trend-abnormal', 'Abnormal result trends', 'observation', {
    description: 'For one test, the share of the results of each month that are high, low or abnormal.', unit: 'percent of judged results',
    limitations: [...abnormal.limitations, 'Results that could not be judged are not in the share. A month with no judged result is left empty, and a month with few results can swing widely.'],
    params: { measure: abnormal.params.measure, unit: abnormal.params.unit },
    english: `What share of {measure} results in {unit} were high, low or abnormal in each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${abnormal.ctes(t)}`,
    sql: () => `SELECT cal.month, round(100.0 * count(*) FILTER (WHERE judged.result_flag IN ('high', 'low', 'abnormal')) / nullif(count(*) FILTER (WHERE judged.result_flag <> 'not judged'), 0), 1) AS percent,
  count(judged.result_flag)::int AS results FROM cal LEFT JOIN judged ON to_char(judged.day, 'YYYY-MM') = cal.month GROUP BY 1 ORDER BY 1`,
    mapping: line('month', 'percent', 'Percent abnormal')
  }), example: { measure: abnormal.example.measure, unit: abnormal.example.unit } }
];

// shared with viz-catalog-intervals.js (nos. 112-120)
module.exports.helpers = { CATEGORY, NOTE, inPop, WHO, months, top, events, coded, best, own, line, perMonthAndCode };
