'use strict';
// Visualization templates, category H part 2 (blueprint nos. 112-120): intervals and calendars. Same definition format as
// viz-catalog-trends.js, whose helpers it reuses. Records without a date are left out; a record imported twice counts once.
// Periods end on the latest clinical date in the data, and a month or week with no record is shown as 0, not skipped.
const { filters } = require('./tpl-catalog-people');
const { CATEGORY, NOTE, inPop, WHO, months, top, events, coded, best, line } = require('./viz-catalog-trends').helpers;

const KEY = `coalesce(j->>'id', j::text)`;
const concept = field => `coalesce(j->'${field}'->'coding'->0->>'display', j->'${field}'->>'text')`;
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const pick = (domain, label) => ({ type: 'concept', domain, required: true, label });
const BOX = ['lowest', 'p25', 'median', 'p75', 'highest'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const q = p => `round((percentile_cont(${p}) WITHIN GROUP (ORDER BY days))::numeric, 1)`;
// a clearer name where two codes share one
const labelled = `CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END`;

// as the step `cal`: the months of the period, each marked 1 (earlier) or 2 (latest), the latest N months being period 2
const halves = t => { const n = t.bind(Number(t.param('months'))); return `cal AS (SELECT to_char(m, 'YYYY-MM') AS month,
  CASE WHEN m > date_trunc('month', (SELECT d FROM ref)::timestamp) - (${n}::int * interval '1 month') THEN 2 ELSE 1 END AS period FROM generate_series(
  date_trunc('month', (SELECT d FROM ref)::timestamp) - ((2 * ${n}::int - 1) * interval '1 month'),
  date_trunc('month', (SELECT d FROM ref)::timestamp), interval '1 month') m)`; };
// as the step `cal`: the months of the period, and the months before it that a rolling average needs
const lead = t => { const n = t.bind(Number(t.param('months'))), w = t.bind(Number(t.param('window'))); return `cal AS (SELECT to_char(m, 'YYYY-MM') AS month FROM generate_series(
  date_trunc('month', (SELECT d FROM ref)::timestamp) - ((${n}::int + ${w}::int - 2) * interval '1 month'),
  date_trunc('month', (SELECT d FROM ref)::timestamp), interval '1 month') m)`; };
const calendar = t => `cal AS (SELECT to_char(m, 'YYYY-MM') AS month FROM generate_series(
  date_trunc('month', (SELECT d FROM ref)::timestamp) - ((${t.bind(Number(t.param('months')))}::int - 1) * interval '1 month'),
  date_trunc('month', (SELECT d FROM ref)::timestamp), interval '1 month') m)`;

// counts of a whole number in up to 20 equal steps: from, to, count (the step is the step `w`)
const bins = (value, column, last) => `SELECT (floor(${value}::numeric / w.step) * w.step)::int AS from_${column}, (floor(${value}::numeric / w.step) * w.step + w.step)::int AS to_${column}, count(*)::int AS ${last}`;

const WITH_TIME = `j->'period'->>'start' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}'`;
const weeks = n => ({ type: 'integer', min: 4, max: 40, default: n, label: 'Weeks to show' });
const concepts = { diagnosis: pick('diagnosis', 'Diagnosis'), test: pick('observation', 'Test'), medication: pick('medication', 'Medication') };
const example = { diagnosis: { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' },
  test: { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' },
  medication: { domain: 'medication', system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '860975', display: 'Metformin' } };

// every parameter is named in the definition: none is added here
const own = (number, id, title, domain, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'temporal', unit: 'records', grain: 'group', dates: true,
  requires: ['patient', { domain, dates: true }], ...def });

module.exports = [
  own(112, 'viz-onset-timeline', 'Diagnosis onset timeline', 'diagnosis', {
    unit: 'diagnoses', params: { ...filters(), top: { type: 'integer', min: 1, max: 40, default: 15, label: 'How many diagnoses to show' } },
    description: 'For each of the most common diagnoses, a bar from the earliest to the latest onset date in the data.',
    limitations: ['The bar starts at the first record of the diagnosis in the whole population, not at a patient’s own onset. Records without a code or an onset date are left out. A single date is drawn as one day.'],
    english: 'When did each of the {top} most common diagnoses first and last start for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `has AS (SELECT patient_id, btrim(code) AS code, code_system, ${concept('code')} AS name, onset_date::date AS day FROM dx
  WHERE code IS NOT NULL AND onset_date IS NOT NULL AND ${inPop})`,
    sql: t => `SELECT diagnosis, first_recorded, latest_recorded FROM (SELECT mode() WITHIN GROUP (ORDER BY name) AS diagnosis, to_char(min(day), 'YYYY-MM-DD') AS first_recorded,
  to_char(max(day), 'YYYY-MM-DD') AS latest_recorded, min(day) AS first_day, count(DISTINCT patient_id) AS n FROM has GROUP BY code_system, code
  ORDER BY 5 DESC, code, code_system LIMIT ${t.bind(Number(t.param('top')))}::int) s ORDER BY first_day, n DESC, 1`,
    mapping: { chart: 'timeline', labels: ['diagnosis'], values: ['first_recorded', 'latest_recorded'] }
  }),
  own(113, 'viz-gap-between-encounters', 'Time between clinical events', 'encounter', {
    unit: 'gaps', params: filters(),
    description: 'How many days passed between one encounter of a patient and the next, counted in up to 20 equal steps.',
    limitations: ['Encounters only: diagnoses, medications, tests and procedures are not events here. Two encounters on one day count as one. A patient with one encounter has no gap, and a long gap may only mean care elsewhere.'],
    english: 'How many days passed between consecutive encounters of {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `days AS (SELECT DISTINCT patient_id, start_date::date AS day FROM en WHERE start_date IS NOT NULL AND ${inPop}),
gaps AS (SELECT day - lag(day) OVER (PARTITION BY patient_id ORDER BY day) AS days FROM days),
w AS (SELECT greatest(ceil((max(days) + 1) / 20.0), 1)::int AS step FROM gaps WHERE days IS NOT NULL)`,
    sql: () => `${bins('days', 'days', 'gaps')} FROM gaps CROSS JOIN w WHERE days IS NOT NULL GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_days', 'to_days', 'gaps'], valueTitle: 'Gaps between encounters' }
  }),
  own(114, 'viz-diagnosis-to-treatment', 'First diagnosis to treatment interval', 'diagnosis', {
    unit: 'patients', requires: ['patient', { domain: 'diagnosis', dates: true }, { domain: 'medication', dates: true }],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 15, default: 6, label: 'How many diagnoses to show' } },
    description: 'For each of the most common diagnoses, the days from a patient’s first dated record of it to the first medication record on or after that day: lowest, quartiles, median and longest.',
    limitations: ['Any medication counts as treatment, not only one for the diagnosis. Only patients with a medication record on or after the diagnosis are in the box; the rest are not drawn. A diagnosis with no such patient is not shown. Time to a record is not time to a treatment that was taken.'],
    english: 'How many days passed from the first record of each of the {top} most common diagnoses to the first medication record, for {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `d AS (SELECT patient_id, btrim(code) AS code, code_system, onset_date::date AS day, ${concept('code')} AS name FROM dx WHERE code IS NOT NULL AND onset_date IS NOT NULL AND ${inPop}),
best AS (SELECT code_system, code, count(DISTINCT patient_id) AS n FROM d GROUP BY 1, 2 ORDER BY 3 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int),
first AS (SELECT d.patient_id, d.code_system, d.code, mode() WITHIN GROUP (ORDER BY d.name) AS name, min(d.day) AS start FROM d
  JOIN best b ON b.code = d.code AND b.code_system IS NOT DISTINCT FROM d.code_system GROUP BY 1, 2, 3),
gap AS (SELECT f.patient_id, f.code_system, f.code, f.name, min(r.prescribed_date::date) - f.start AS days FROM first f
  LEFT JOIN rx r ON r.patient_id = f.patient_id AND r.prescribed_date IS NOT NULL AND r.prescribed_date::date >= f.start GROUP BY f.patient_id, f.code_system, f.code, f.name, f.start)`,
    sql: () => `SELECT ${labelled} AS diagnosis, lowest, p25, median, p75, highest, treated, patients FROM (
  SELECT code_system, code, mode() WITHIN GROUP (ORDER BY name) AS name, min(days) AS lowest, ${q(0.25)} AS p25, ${q(0.5)} AS median, ${q(0.75)} AS p75, max(days) AS highest,
    count(days)::int AS treated, count(*)::int AS patients FROM gap GROUP BY code_system, code HAVING count(days) > 0) s ORDER BY patients DESC, 1`,
    mapping: { chart: 'box', labels: ['diagnosis'], values: BOX, valueTitle: 'Days to the first medication record' }
  }),
  own(115, 'viz-sequence-funnel', 'Diagnosis-to-test-to-treatment sequence', 'diagnosis', {
    unit: 'patients', requires: ['patient', { domain: 'diagnosis', dates: true }, { domain: 'observation', dates: true }, { domain: 'medication', dates: true }],
    params: { ...filters(), ...concepts }, example,
    description: 'Patients with a dated diagnosis, those among them with the chosen test on or after the diagnosis, and those among these with the chosen medication on or after that test.',
    limitations: ['Each step counts only patients who passed the one before, and a step is the first record on or after the previous one. No record does not mean it was not done. The order is the order of dates, not a care pathway.'],
    english: 'How many patients of {population}[, recorded as {gender}][, {age}] with {diagnosis} later had {test} recorded, and after that {medication}?',
    ctes: t => `first AS (SELECT patient_id, min(onset_date)::date AS start FROM dx WHERE ${is(t, 'diagnosis')} AND onset_date IS NOT NULL AND ${inPop} GROUP BY 1),
tested AS (SELECT f.patient_id, min(o.effective_date::date) AS day FROM first f JOIN ob o ON o.patient_id = f.patient_id
  WHERE ${is(t, 'test')} AND o.effective_date IS NOT NULL AND o.effective_date::date >= f.start GROUP BY 1),
treated AS (SELECT s.patient_id FROM tested s JOIN rx r ON r.patient_id = s.patient_id
  WHERE ${is(t, 'medication')} AND r.prescribed_date IS NOT NULL AND r.prescribed_date::date >= s.day GROUP BY 1)`,
    sql: () => `SELECT step, patients, percent FROM (
  SELECT 1 AS n, 'Diagnosis recorded' AS step, count(*)::int AS patients, round(100.0 * count(*) / nullif(count(*), 0), 1) AS percent FROM first
  UNION ALL SELECT 2, 'Then the test', count(*)::int, round(100.0 * count(*) / nullif((SELECT count(*) FROM first), 0), 1) FROM tested
  UNION ALL SELECT 3, 'Then the medication', count(*)::int, round(100.0 * count(*) / nullif((SELECT count(*) FROM first), 0), 1) FROM treated) s ORDER BY n`,
    mapping: { chart: 'bar', labels: ['step'], values: ['patients'], horizontal: true, valueTitle: 'Patients' }
  }),
  own(116, 'viz-weekday-hour', 'Event frequency by weekday and hour', 'encounter', {
    unit: 'encounters', params: { ...filters(), months: months(12) },
    description: 'How many encounters started in each hour of each weekday.',
    limitations: [NOTE, 'Only encounters whose start carries a time of day; a start with a date alone is left out. Times are as recorded, without time-zone correction. Weekdays are the calendar days of the recorded time.'],
    english: `How many encounters started in each hour of each weekday ${WHO}?`,
    ctes: t => `${calendar(t)},
ev AS (SELECT DISTINCT patient_id, ${KEY} AS k, start_date AS at FROM en WHERE start_date IS NOT NULL AND ${WITH_TIME} AND ${inPop}
  AND to_char(start_date, 'YYYY-MM') IN (SELECT month FROM cal) AND start_date::date <= (SELECT d FROM ref)),
slots AS (SELECT w, h FROM generate_series(1, 7) w CROSS JOIN generate_series(0, 23) h)`,
    sql: () => `SELECT lpad(s.h::text, 2, '0') AS hour, trim(to_char(DATE '2024-01-01' + (s.w - 1), 'Day')) AS weekday, count(ev.k)::int AS encounters
FROM slots s LEFT JOIN ev ON extract(isodow FROM ev.at)::int = s.w AND extract(hour FROM ev.at)::int = s.h GROUP BY s.w, s.h ORDER BY s.w, s.h`,
    mapping: { chart: 'heatmap', labels: ['hour'], group: 'weekday', values: ['encounters'], valueTitle: 'Encounters' }
  }),
  own(117, 'viz-activity-calendar', 'Clinical activity calendar', 'encounter', {
    unit: 'encounters', params: { ...filters(), weeks: weeks(26) },
    description: 'A calendar of encounters: one column for each week, one row for each weekday, shaded by how many encounters began that day.',
    limitations: [NOTE, 'Encounters only, by start date. A day with none is 0. The latest week may be partial, because it ends on the latest date in the data. Weeks start on Monday.'],
    english: 'How many encounters began on each day of the last {weeks} weeks for {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `cal AS (SELECT d::date AS day FROM generate_series(date_trunc('week', (SELECT d FROM ref)::timestamp) - ((${t.bind(Number(t.param('weeks')))}::int - 1) * interval '1 week'),
  (SELECT d FROM ref)::timestamp, interval '1 day') d),
ev AS (SELECT DISTINCT patient_id, ${KEY} AS k, start_date::date AS day FROM en WHERE start_date IS NOT NULL AND start_date::date <= (SELECT d FROM ref) AND ${inPop})`,
    sql: () => `SELECT to_char(date_trunc('week', cal.day), 'YYYY-MM-DD') AS week_starting, trim(to_char(cal.day, 'Day')) AS weekday, count(ev.k)::int AS encounters
FROM cal LEFT JOIN ev ON ev.day = cal.day GROUP BY cal.day ORDER BY date_trunc('week', cal.day), extract(isodow FROM cal.day)`,
    mapping: { chart: 'heatmap', labels: ['week_starting'], group: 'weekday', values: ['encounters'], valueTitle: 'Encounters' }
  }),
  own(118, 'viz-rolling-trend', 'Rolling average clinical trends', 'encounter', {
    unit: 'encounters', params: { ...filters(), months: months(36), window: { type: 'integer', min: 2, max: 12, default: 3, label: 'Months in the average' } },
    description: 'Encounters in each month, with a rolling average over the chosen number of months that smooths out short swings.',
    limitations: [NOTE, 'The average of a month is that month and the ones before it, so it lags behind a change. It is drawn from the first month that has a full window. The months before the period that the average needs are read from the data but not drawn.'],
    english: 'How many encounters were recorded in each month, and what is the rolling average over {window} months, for {population}[, recorded as {gender}][, {age}] over the last {months} months?',
    ctes: t => `${lead(t)},\n${events('en', 'start_date')},
m AS (SELECT cal.month, count(ev.k)::int AS records, row_number() OVER (ORDER BY cal.month) AS rn,
  avg(count(ev.k)) OVER (ORDER BY cal.month ROWS BETWEEN ${t.bind(Number(t.param('window')))}::int - 1 PRECEDING AND CURRENT ROW) AS average
  FROM cal LEFT JOIN ev ON ev.month = cal.month GROUP BY cal.month)`,
    sql: t => { const w = t.bind(Number(t.param('window'))); return `SELECT month, 'Encounters in the month' AS series, records::numeric AS encounters FROM m WHERE rn >= ${w}::int
UNION ALL SELECT month, 'Rolling average', round(average, 1) FROM m WHERE rn >= ${w}::int ORDER BY 1, 2`; },
    mapping: { ...line('month', 'encounters', 'Encounters', 'series') }
  }),
  own(119, 'viz-before-after', 'Before-and-after period comparison', 'diagnosis', {
    unit: 'records', params: { ...filters(), months: { ...months(12), max: 60, label: 'Months in each period' }, top },
    description: 'Diagnosis records of the most recorded diagnoses in the latest period and in the period of the same length before it, one line for each diagnosis.',
    limitations: [NOTE, 'The latest period ends on the latest date in the data and may be partial, which lowers its count. A change can come from how data was recorded or imported, not from the patients. Diagnoses are the most recorded over both periods together.'],
    english: 'How many records of the {top} most common diagnoses were there in the last {months} months compared with the {months} months before, for {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${halves(t)},\n${coded('dx', 'onset_date', 'code')},\n${best(t)}`,
    sql: () => `SELECT CASE c.period WHEN 1 THEN 'Earlier period' ELSE 'Latest period' END AS period, n.label AS diagnosis, count(ev.k)::int AS records
FROM cal c CROSS JOIN named n LEFT JOIN ev ON ev.month = c.month AND ev.code = n.code AND ev.code_system IS NOT DISTINCT FROM n.code_system
GROUP BY c.period, n.total, n.label ORDER BY c.period, n.total DESC, 2`,
    mapping: line('period', 'records', 'Records', 'diagnosis')
  }),
  own(120, 'viz-cumulative', 'Cumulative event progression', 'diagnosis', {
    unit: 'records', params: { ...filters(), months: months(36), top },
    description: 'Diagnosis records added up month by month from the start of the period, stacked for the most recorded diagnoses.',
    limitations: [NOTE, 'Adds up only the records inside the period, so it starts at 0 and says nothing about earlier history. Records, not patients: one patient with several records adds several.'],
    english: `How many records of the {top} most common diagnoses had been added up by each month ${WHO}?`,
    ctes: t => `${calendar(t)},\n${coded('dx', 'onset_date', 'code')},\n${best(t)}`,
    sql: () => `SELECT month, diagnosis, (sum(records) OVER (PARTITION BY diagnosis ORDER BY month))::int AS cumulative FROM (
  SELECT cal.month, n.label AS diagnosis, n.total, count(ev.k)::int AS records FROM cal CROSS JOIN named n
  LEFT JOIN ev ON ev.month = cal.month AND ev.code = n.code AND ev.code_system IS NOT DISTINCT FROM n.code_system GROUP BY cal.month, n.total, n.label) s
ORDER BY month, total DESC, diagnosis`,
    mapping: { ...line('month', 'cumulative', 'Records so far', 'diagnosis'), chart: 'area' }
  })
];
