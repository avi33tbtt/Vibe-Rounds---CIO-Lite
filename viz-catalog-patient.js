'use strict';
// Visualization templates, category F part 1 (blueprint nos. 70-77): one patient over time. Same definition format as
// viz-catalog-people.js. The patient is a bound parameter, inside the population, cohort and filters.
// The same record imported into two batches counts once. Nothing here is saved or sent to the AI (public/output.js).
const { filters } = require('./tpl-catalog-people');

const concept = field => `coalesce(j->'${field}'->'coding'->0->>'display', j->'${field}'->>'text')`;
// the chosen patient, as the step `me`
const me = t => `me AS (SELECT patient_id FROM pop WHERE patient_id = ${t.bind(t.param('patient'))}::text)`;
const mine = 'patient_id IN (SELECT patient_id FROM me)';
// every dated event: lane, name, day. DISTINCT drops the copies from a second batch
const SOURCES = {
  encounter: ['Encounter', 'en', 'start_date', `coalesce(nullif(btrim(cls), ''), 'unknown')`],
  diagnosis: ['Diagnosis', 'dx', 'onset_date', `coalesce(${concept('code')}, btrim(code), 'unnamed')`],
  medication: ['Medication', 'rx', 'prescribed_date', `coalesce(${concept('medicationCodeableConcept')}, btrim(code), 'unnamed')`],
  test: ['Test', 'ob', 'effective_date', `coalesce(${concept('code')}, btrim(code), 'unnamed')`],
  procedure: ['Procedure', 'pr', 'performed_date', `coalesce(${concept('code')}, btrim(code), 'unnamed')`],
  immunization: ['Immunization', 'im', 'occurrence_date', `coalesce(${concept('vaccineCode')}, btrim(code), 'unnamed')`]
};
const events = keys => keys.map(k => { const [lane, view, date, name] = SOURCES[k];
  return `SELECT DISTINCT '${lane}'::text AS kind, ${name} AS name, ${date}::date AS day FROM ${view} WHERE ${mine} AND ${date} IS NOT NULL`; }).join('\nUNION ALL\n');
// first to latest record of each name
const spans = (key, column) => `SELECT name AS ${column}, to_char(min(day), 'YYYY-MM-DD') AS first_recorded, to_char(max(day), 'YYYY-MM-DD') AS latest_recorded, count(*)::int AS days_recorded
FROM (${events([key])}) e GROUP BY 1 ORDER BY 2, 1`;

const patient = { type: 'patient', required: true, label: 'Patient' };
const unit = test => ({ type: 'value', source: 'observation-units', for: test, required: true, label: 'Unit' });
const ONE = 'One patient’s recorded data, which may be incomplete: no record does not mean it did not happen. Records without a date are left out.';
const own = (number, id, title, def) => ({ id, number, version: 1, title, category: 'Patient timelines', family: 'temporal', unit: 'records', grain: 'record', dates: true,
  requires: ['patient'], params: { patient, ...filters() }, example: { patient: 'example' }, ...def, limitations: [ONE, ...(def.limitations || [])] });
const timeline = (label) => ({ chart: 'timeline', labels: [label], values: ['first_recorded', 'latest_recorded'] });
const EVENTS = { chart: 'events', labels: ['lane', 'event'], values: ['day'] };
const ask = what => `${what} for patient {patient}[, recorded as {gender}][, {age}]?`;
const match = (t, c) => `(btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text)`;

module.exports = [
  own(70, 'viz-patient-visits', 'Patient visits by class', {
    description: 'Each encounter of one patient as a dot on the line of its class.', requires: ['patient', { domain: 'encounter', dates: true }],
    english: ask('When were the encounters of each class'), ctes: me,
    sql: () => `SELECT kind AS record_type, name AS lane, name AS event, to_char(day, 'YYYY-MM-DD') AS day FROM (${events(['encounter'])}) e ORDER BY day, lane`,
    mapping: EVENTS, limitations: ['Several encounters of one class on one day are one dot.'] }),
  own(71, 'viz-patient-clinical-timeline', 'Individual patient clinical timeline', {
    description: 'Everything dated in one patient’s record, one line for each kind of record.', english: ask('What is recorded over time'), ctes: me,
    sql: () => `SELECT kind AS lane, string_agg(name, ', ' ORDER BY name) AS event, to_char(day, 'YYYY-MM-DD') AS day FROM (
${events(Object.keys(SOURCES))}) e GROUP BY kind, e.day ORDER BY e.day, kind`,
    mapping: EVENTS, limitations: ['One dot holds all records of one kind on one day.'] }),
  own(72, 'viz-patient-lab', 'Patient laboratory trajectory', {
    description: 'The results of one test for one patient, by date.', requires: ['patient', { domain: 'observation', dates: true }],
    params: { patient, measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' }, unit: unit('measure'), ...filters() },
    example: { patient: 'example', measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4' }, unit: '%' },
    english: ask('How did {measure} in {unit} change over time'),
    ctes: t => `${me(t)},\nres AS (SELECT DISTINCT effective_date, value FROM ob WHERE ${mine} AND effective_date IS NOT NULL AND value IS NOT NULL AND ${match(t, t.param('measure'))} AND btrim(unit) = ${t.bind(t.param('unit'))}::text)`,
    sql: () => `SELECT to_char(effective_date, 'YYYY-MM-DD') AS day, round(avg(value)::numeric, 2) AS result FROM res GROUP BY 1 ORDER BY 1`,
    mapping: { chart: 'line', labels: ['day'], values: ['result'], valueTitle: 'Result' },
    limitations: ['One unit at a time, never converted. Results on the same day are averaged. Dates are spaced evenly, not to scale.'] }),
  own(73, 'viz-patient-labs', 'Multiple laboratory trajectories', {
    description: 'Up to four tests for one patient, one small line chart each with its own scale.', requires: ['patient', { domain: 'observation', dates: true }],
    params: { patient, measures: { type: 'concept', domain: 'observation', multi: true, max: 4, required: true, label: 'Tests (up to 4)' }, ...filters() },
    example: { patient: 'example', measures: [{ domain: 'observation', system: 'http://loinc.org', code: '4548-4' }] },
    english: ask('How did {measures} change over time'),
    ctes: t => `${me(t)},\nres AS (SELECT DISTINCT effective_date::date AS day, btrim(code) AS code, coalesce(${concept('code')}, btrim(code)) || ' (' || coalesce(nullif(btrim(unit), ''), 'no unit') || ')' AS test, effective_date, value
  FROM ob WHERE ${mine} AND effective_date IS NOT NULL AND value IS NOT NULL AND (${t.param('measures').map(c => match(t, c)).join(' OR ')}))`,
    sql: () => `SELECT to_char(day, 'YYYY-MM-DD') AS day, test, round(avg(value)::numeric, 2) AS result FROM res GROUP BY res.day, test ORDER BY res.day, test`,
    mapping: { chart: 'multiples', labels: ['day'], group: 'test', values: ['result'], valueTitle: 'Result' },
    limitations: ['A test recorded in two units is drawn as two charts. Results on the same day are averaged. Dates are spaced evenly, not to scale.'] }),
  own(74, 'viz-patient-diagnoses', 'Patient diagnosis timeline', {
    description: 'For each diagnosis of one patient, from its first to its latest recorded onset date.', requires: ['patient', { domain: 'diagnosis', dates: true }],
    english: ask('When were the diagnoses recorded'), ctes: me, sql: () => spans('diagnosis', 'diagnosis'), mapping: timeline('diagnosis'),
    limitations: ['A bar joins the first and latest record. It does not mean the condition was active in between.'] }),
  own(75, 'viz-patient-medications', 'Patient medication timeline', {
    description: 'For each medication of one patient, from its first to its latest recorded date.', requires: ['patient', { domain: 'medication', dates: true }],
    english: ask('When were the medications recorded'), ctes: me, sql: () => spans('medication', 'medication'), mapping: timeline('medication'),
    limitations: ['A bar joins the first and latest record. It does not mean the medicine was taken in between.'] }),
  own(76, 'viz-patient-encounters', 'Patient encounter timeline', {
    description: 'Each encounter of one patient, from its start to its end.', requires: ['patient', { domain: 'encounter', dates: true }],
    english: ask('When did each encounter start and end'), ctes: me,
    sql: () => `SELECT to_char(start_day, 'YYYY-MM-DD') || ' ' || class AS encounter, to_char(start_day, 'YYYY-MM-DD') AS started, to_char(max(end_day), 'YYYY-MM-DD') AS ended FROM (
  SELECT start_date::date AS start_day, greatest(coalesce(end_date, start_date), start_date)::date AS end_day, coalesce(nullif(btrim(cls), ''), 'unknown') AS class FROM en WHERE ${mine} AND start_date IS NOT NULL) e
GROUP BY start_day, class ORDER BY start_day, class`,
    mapping: { chart: 'timeline', labels: ['encounter'], values: ['started', 'ended'] },
    limitations: ['An encounter without an end date is drawn as one day. Encounters of one class starting on one day are one bar.'] }),
  own(77, 'viz-patient-events', 'Patient clinical event sequence', {
    description: 'Diagnoses, medications, procedures and immunizations of one patient in the order first recorded, one line for each.', english: ask('In what order were clinical events recorded'), ctes: me,
    sql: () => `SELECT kind || ': ' || name AS lane, name AS event, to_char(day, 'YYYY-MM-DD') AS day FROM (
  SELECT e.*, min(day) OVER (PARTITION BY kind, name) AS first_day FROM (
${events(['diagnosis', 'medication', 'procedure', 'immunization'])}) e) s ORDER BY first_day, lane, s.day`,
    mapping: EVENTS, limitations: ['Encounters and tests are left out; see the clinical timeline.'] })
];
module.exports.shared = { me, mine, events, match, unit, patient, own, ask, concept, EVENTS };
