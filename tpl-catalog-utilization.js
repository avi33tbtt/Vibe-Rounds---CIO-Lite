'use strict';
// Utilization templates (task P04; blueprint §10 family 19). Same definition format as the others. Views en, pr, ob.
// The same record imported into two batches of a group counts once.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const KEY = `coalesce(j->>'id', j::text)`;
// one row per patient and dated encounter
const ENC = `enc AS (SELECT DISTINCT ON (patient_id, k) patient_id, coalesce(cls, 'unknown') AS type, start_date::date AS start_day, end_date::date AS end_day FROM (
  SELECT patient_id, cls, start_date, end_date, ${KEY} AS k FROM en WHERE start_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k)`;
const needsEncounters = ['patient', { domain: 'encounter', dates: true }];
const FORMATS = { month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' };

module.exports = [
  {
    id: 'length-of-stay', version: 1, title: 'Length of stay', category: 'Utilization',
    description: 'For each encounter type, the mean, median and longest number of days from start to end date.',
    limitations: ['Only encounters with both dates; one that starts and ends on the same day is 0 days. An end before the start is left out. Check which type means an admission in your data.'],
    unit: 'encounters', grain: 'group', requires: needsEncounters, dates: true, params: filters(),
    english: 'How long did the encounters of {population}[, recorded as {gender}][, {age}] last, by type?',
    ctes: () => ENC,
    sql: () => `SELECT type, count(DISTINCT patient_id)::int AS patients, count(*)::int AS encounters, round(avg(end_day - start_day), 1) AS mean_days,
  round((percentile_cont(0.5) WITHIN GROUP (ORDER BY end_day - start_day))::numeric, 1) AS median_days, max(end_day - start_day) AS longest_days
FROM enc WHERE end_day >= start_day GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'repeat-visit', version: 1, title: 'Repeat visit within a number of days', category: 'Utilization',
    description: 'How many patients had another encounter starting within the chosen number of days after an earlier one ended.',
    limitations: ['Any encounter type, planned or not: this is not an unplanned readmission rate. Where the end date is missing, the start date is used. Recent encounters have had less time to be followed by another.'],
    unit: 'patients', denominator: 'Percentages are of patients with at least one dated encounter.', grain: 'group', requires: needsEncounters, dates: true,
    params: { ...filters(), days: { type: 'integer', min: 1, max: 365, default: 30, label: 'Within how many days' } },
    english: 'How many {population}[, recorded as {gender}][, {age}] had another encounter within {days} days of an earlier one?',
    ctes: t => `${ENC},
nxt AS (SELECT patient_id, lead(start_day) OVER (PARTITION BY patient_id ORDER BY start_day, end_day) - coalesce(end_day, start_day) AS gap FROM enc),
per AS (SELECT patient_id, coalesce(bool_or(gap BETWEEN 1 AND ${t.bind(t.param('days'))}::int), false) AS again FROM nxt GROUP BY 1)`,
    sql: () => `SELECT CASE WHEN again THEN 'repeat visit' ELSE 'no repeat visit' END AS outcome, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM per), 0), 1) AS percent
FROM per GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'procedure-trend', version: 1, title: 'Procedures over time', category: 'Utilization',
    description: 'The number of procedure records and patients in each month, quarter or year.',
    limitations: ['All procedure codes together. Undated records are left out. Periods with none are not listed.'],
    unit: 'records', grain: 'group', requires: ['patient', { domain: 'procedure', dates: true }], dates: true,
    params: { ...filters(), interval: { type: 'choice', options: Object.keys(FORMATS), default: 'month', label: 'One row per' } },
    english: 'How many procedures were recorded in each {interval} for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `proc AS (SELECT DISTINCT ON (patient_id, k) patient_id, performed_date FROM (
  SELECT patient_id, performed_date, ${KEY} AS k FROM pr WHERE performed_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k)`,
    sql: t => `SELECT to_char(performed_date, ${t.bind(FORMATS[t.param('interval') || 'month'])}::text) AS period, count(DISTINCT patient_id)::int AS patients, count(*)::int AS records FROM proc GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'tests-by-encounter-type', version: 1, title: 'Tests by encounter type', category: 'Utilization',
    description: 'How many test results fall within the dates of each type of encounter.',
    limitations: ['Matched by date, not by the recorded encounter link. A result on a day with two types of encounter is counted under both. An encounter with no end date covers its start day only.'],
    unit: 'records', grain: 'group', requires: ['patient', { domain: 'encounter', dates: true }, { domain: 'observation', dates: true }], dates: true,
    params: filters(),
    english: 'How many test results of {population}[, recorded as {gender}][, {age}] fall within each type of encounter?',
    ctes: () => `${ENC},
obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, k, effective_date::date AS day FROM (
  SELECT patient_id, effective_date, ${KEY} AS k FROM ob WHERE effective_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k),
hit AS (SELECT DISTINCT o.patient_id, o.k, coalesce(e.type, 'no encounter on that date') AS type FROM obs o
  LEFT JOIN enc e ON e.patient_id = o.patient_id AND o.day BETWEEN e.start_day AND coalesce(e.end_day, e.start_day))`,
    sql: () => `SELECT type, count(DISTINCT patient_id)::int AS patients, count(*)::int AS results FROM hit GROUP BY 1 ORDER BY 1`
  }
];
