'use strict';
// Visualization templates, category F part 2 (blueprint nos. 78-85): views of one patient. Helpers, privacy rules and
// limits are those of viz-catalog-patient.js.
const { me, mine, events, match, unit, patient, own, ask, concept, EVENTS } = require('./viz-catalog-patient').shared;
const { filters } = require('./tpl-catalog-people');
const abnormal = require('./tpl-catalog-ranges').find(d => d.id === 'abnormal-results');

const tests = { requires: ['patient', { domain: 'observation', dates: true }] };
const oneTest = { ...tests, params: { patient, measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' }, unit: unit('measure'), ...filters() },
  example: { patient: 'example', measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4' }, unit: '%' } };
const view = (number, id, title, def) => own(number, id, title, { category: 'Patient views', ...def });
// the patient's dated numeric results, one per test (with its unit) and day
const results = t => `${me(t)},
res AS (SELECT test, day, round(avg(value)::numeric, 2) AS result FROM (
  SELECT DISTINCT coalesce(${concept('code')}, btrim(code)) || ' (' || coalesce(nullif(btrim(unit), ''), 'no unit') || ')' AS test, effective_date, effective_date::date AS day, value
  FROM ob WHERE ${mine} AND effective_date IS NOT NULL AND value IS NOT NULL) r GROUP BY test, day)`;
// the tests with the most days recorded
const top = n => `best AS (SELECT test FROM res GROUP BY test HAVING count(*) > 1 ORDER BY count(*) DESC, test LIMIT ${n})`;
const oneResults = t => `${me(t)},
res AS (SELECT day, round(avg(value)::numeric, 2) AS result FROM (SELECT DISTINCT effective_date, effective_date::date AS day, value FROM ob
  WHERE ${mine} AND effective_date IS NOT NULL AND value IS NOT NULL AND ${match(t, t.param('measure'))} AND btrim(unit) = ${t.bind(t.param('unit'))}::text) r GROUP BY day)`;
// the records of each domain, one row per patient and record
const DOMAINS = [['Encounters', 'en'], ['Diagnoses', 'dx'], ['Medications', 'rx'], ['Tests', 'ob'], ['Procedures', 'pr'], ['Immunizations', 'im'], ['Allergies', 'al']];
const records = view => `SELECT DISTINCT patient_id, coalesce(j->>'id', j::text) AS k FROM ${view}`;

module.exports = [
  view(78, 'viz-patient-first-latest', 'First versus latest test result', {
    ...tests, description: 'The first and latest result of up to six of the patient’s most recorded tests, one small slope chart each.',
    english: ask('How do the first and latest test results compare'),
    ctes: t => `${results(t)},\n${top(6)},\nends AS (SELECT test, day, result, row_number() OVER (PARTITION BY test ORDER BY day) AS a, row_number() OVER (PARTITION BY test ORDER BY day DESC) AS z FROM res WHERE test IN (SELECT test FROM best))`,
    sql: () => `SELECT CASE WHEN a = 1 THEN 'First' ELSE 'Latest' END AS point, test, result, to_char(day, 'YYYY-MM-DD') AS day FROM ends WHERE a = 1 OR z = 1 ORDER BY point, test`,
    mapping: { chart: 'multiples', labels: ['point'], group: 'test', values: ['result'], valueTitle: 'Result' },
    limitations: ['Only tests recorded on two days or more. Same-day results are averaged. Two points say nothing about what happened in between.'] }),
  view(79, 'viz-patient-change', 'Patient test result change', {
    ...oneTest, description: 'The first result of one test, then each change from the result before.',
    english: ask('How did {measure} in {unit} change from one result to the next'), ctes: oneResults,
    sql: () => `SELECT to_char(day, 'YYYY-MM-DD') AS day, result, coalesce(result - lag(result) OVER (ORDER BY day), result) AS change FROM res ORDER BY 1`,
    mapping: { chart: 'waterfall', labels: ['day'], values: ['change'], valueTitle: 'Result' },
    limitations: ['The first bar is the first result; later bars are differences. Same-day results are averaged.'] }),
  view(80, 'viz-patient-parameters', 'Patient clinical parameter dashboard', {
    ...tests, description: 'Small charts of up to eight of the patient’s most recorded tests.',
    english: ask('How did the most recorded clinical parameters change'),
    ctes: t => `${results(t)},\n${top(8)}`,
    sql: () => `SELECT to_char(day, 'YYYY-MM-DD') AS day, test, result FROM res WHERE test IN (SELECT test FROM best) ORDER BY res.day, test`,
    mapping: { chart: 'multiples', labels: ['day'], group: 'test', values: ['result'], valueTitle: 'Result' },
    limitations: ['Only tests recorded on two days or more. Same-day results are averaged. Dates are spaced evenly, not to scale.'] }),
  view(81, 'viz-patient-abnormal', 'Patient abnormal result timeline', {
    ...oneTest, description: 'The results of one test over time, on separate lines for high, low, abnormal, normal and not judged.',
    english: ask('When were {measure} results in {unit} high, low or abnormal'),
    ctes: t => { const chosen = me(t); return `${abnormal.ctes(t)},\n${chosen}`; },
    sql: () => `SELECT result_flag AS lane, value::float8::text || ' (' || range_source || ')' AS event, to_char(day, 'YYYY-MM-DD') AS day FROM judged WHERE ${mine} AND day IS NOT NULL ORDER BY day, lane`,
    mapping: EVENTS,
    limitations: ['Range order: the Reference ranges tab, the range on the result, the result’s own flag, the demo default, the dictionary limit. Demo defaults and dictionary limits are not clinician reviewed. Not for clinical use.'] }),
  view(82, 'viz-patient-profile', 'Patient clinical profile', {
    requires: ['patient'], dates: false, unit: 'percentile',
    description: 'For each kind of record, the share of the population with no more records than this patient.',
    english: ask('How does the amount of recorded data compare with the population'),
    ctes: t => `${me(t)},\ncounts AS (${DOMAINS.map(([name, v]) => `SELECT '${name}'::text AS domain, p.patient_id, count(r.k)::int AS n FROM pop p LEFT JOIN (${records(v)}) r USING (patient_id) GROUP BY p.patient_id`).join('\nUNION ALL\n')})`,
    sql: () => `SELECT c.domain, c.n AS records, round(100.0 * (SELECT count(*) FROM counts o WHERE o.domain = c.domain AND o.n <= c.n) / (SELECT count(*) FROM counts o WHERE o.domain = c.domain), 0) AS percentile
FROM counts c WHERE ${mine} ORDER BY 1`,
    mapping: { chart: 'radar', labels: ['domain'], values: ['percentile'], valueTitle: 'Percentile' },
    limitations: ['This compares how much is recorded, not how ill a person is.'] }),
  view(83, 'viz-patient-progression', 'Patient disease progression map', {
    unavailable: 'Needs clinician-agreed definitions of disease stages and states, which this app does not have.',
    description: 'A patient’s movement between disease states.', english: ask('How did the disease progress'), ctes: me,
    sql: () => 'SELECT count(DISTINCT patient_id)::int AS patients FROM me', mapping: { chart: 'sankey', labels: ['from', 'to'], values: ['patients'] } }),
  view(84, 'viz-patient-treatments', 'Patient treatment history', {
    description: 'Medications, procedures and immunizations of one patient over time, one line for each.',
    english: ask('What treatments were recorded over time'), ctes: me,
    sql: () => `SELECT kind || ': ' || name AS lane, name AS event, to_char(day, 'YYYY-MM-DD') AS day FROM (
${events(['medication', 'procedure', 'immunization'])}) e ORDER BY e.day, lane`,
    mapping: EVENTS, limitations: ['A dot is a recorded date, not proof that a medicine was taken.'] }),
  view(85, 'viz-patient-overview', 'Patient multi-domain overview', {
    dates: false, description: 'How many records of each kind one patient has.', english: ask('How many records of each kind are there'), ctes: me,
    sql: () => `SELECT ${DOMAINS.map(([name, v]) => `(SELECT count(*) FROM (${records(v)}) r WHERE ${mine})::int AS ${name.toLowerCase()}`).join(',\n  ')}`,
    mapping: { chart: 'kpi', values: DOMAINS.map(([name]) => name.toLowerCase()) },
    limitations: ['Counts include records without a date.'] })
];
