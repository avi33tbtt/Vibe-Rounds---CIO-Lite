'use strict';
// Analytics templates about tests (observations; blueprint §11, nos. 9 to 11, 13 and 14). Same definition format as the others.
// A result is read from the view ob. The same record imported into two batches of a group appears twice there, so every
// template first keeps one row per patient and record (the record id in its JSON; without one, the same code, system,
// value and unit). Values are compared in ONE unit, chosen by the user: units are never converted or mixed.
// Results without a number are left out of the value templates. A result counts once, so a patient with several results
// counts several times in the value statistics (the number of patients is shown next to the number of tests).
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const KEY = `coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit))`;
const share = 'round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1)';

// the step `obs`: one row per patient and record, for the patients in pop. where: more conditions (bound with t.bind)
// dated: also keep the result date (V4 only: V2 refuses it)
const obs = (where, dated) => `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, value, unit, j${dated ? ', effective_date' : ''} FROM (
  SELECT patient_id, btrim(code) AS code, code_system, value, btrim(unit) AS unit, j${dated ? ', effective_date' : ''}, ${dated ? DATED_KEY : KEY} AS k FROM ob
  WHERE code IS NOT NULL AND patient_id IN (SELECT patient_id FROM pop)${where ? ' AND ' + where : ''}) s ORDER BY patient_id, k)`;
// the chosen test and unit: code and system are bound values; a missing system matches a missing system
const measure = t => { const m = t.param('measure'); return `btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text`; };
const inUnit = t => `btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL`;
const chosen = () => ({
  measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
  // the units this test is recorded in; one unit at a time
  unit: { type: 'value', required: true, source: 'observation-units', for: 'measure', label: 'Unit' }
});
const example = { measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' }, unit: '%' };
const bandWidths = { type: 'choice', options: ['5', '10', '20'], label: 'Age band width (years)', labels: { 5: '5-year', 10: '10-year', 20: '20-year' } };
// Dated templates (V4) read the result date, so without a record id it is part of the key: the same value on two days is two results
const DATED_KEY = `coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit, effective_date::text))`;
// a chosen period as a condition on ob: relative periods end on the as-of date; undated results are always left out
const during = t => {
  const p = t.param('period');
  if (!p) return 'effective_date IS NOT NULL';
  if (p.kind === 'absolute') return `effective_date::date BETWEEN ${t.bind(p.from)}::date AND ${t.bind(p.to)}::date`;
  return `effective_date::date > ((SELECT d FROM ref) - ${t.bind(`${p.value} ${p.unit}`)}::interval)::date AND effective_date::date <= (SELECT d FROM ref)`;
};
const INTERVAL_FORMATS = { month: 'YYYY-MM', quarter: 'YYYY-"Q"Q', year: 'YYYY' };
const NUMBER_NOTES = ['Results without a number are left out. Every result counts once, so a patient with several results counts several times.'];

module.exports = [
  {
    id: 'test-frequency', version: 1, limitations: ['Records without a test code are left out. A frequent test says nothing about whether its results were normal.'], title: 'Most common tests', category: 'Tests',
    description: 'The tests recorded most often: code system, code, name, number of patients, number of results and the share of the population with the test.',
    unit: 'patients', denominator: 'Percentages are of all the patients in the population, with or without the test.', grain: 'group',
    requires: ['patient', 'observation'],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many tests to show' } },
    english: 'What are the {top} most common tests recorded for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => obs(''),
    sql: t => `SELECT code_system AS system, code, mode() WITHIN GROUP (ORDER BY ${NAME}) AS display,
  count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests, ${share} AS percent
FROM obs GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int`,
    notes: ['Results are counted once per record: the same record imported twice is one result.']
  },
  {
    id: 'test-value-distribution', version: 1, title: 'Distribution of a test result', category: 'Tests',
    description: 'How the numeric results of one test, in one unit, spread over equal-width ranges between the lowest and highest result. Empty ranges are not listed.',
    unit: 'patients', grain: 'group', requires: ['patient', 'observation'],
    params: { ...filters(), ...chosen(), bins: { type: 'integer', min: 2, max: 50, default: 10, label: 'Number of ranges' } },
    example, notes: NUMBER_NOTES,
    english: 'What is the distribution of {measure} results in {unit}, in {bins} equal-width ranges, among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => obs(`${measure(t)} AND ${inUnit(t)}`),
    sql: t => { const n = t.bind(t.param('bins')) + '::int'; return `SELECT bin, round(lo + (bin - 1) * (hi - lo) / ${n}, 2) AS from_value, round(lo + bin * (hi - lo) / ${n}, 2) AS to_value,
  count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests
FROM (SELECT patient_id, least(width_bucket(value, lo, hi, ${n}), ${n}) AS bin, lo, hi
  FROM obs, (SELECT min(value) AS lo, CASE WHEN max(value) = min(value) THEN min(value) + 1 ELSE max(value) END AS hi FROM obs) r) b
GROUP BY bin, lo, hi ORDER BY bin`; }
  },
  {
    id: 'test-mean-median', version: 1, title: 'Mean and median of a test result', category: 'Tests',
    description: 'The mean and median of the numeric results of one test, in one unit, for each recorded gender or each age band.',
    unit: 'patients', grain: 'group', requires: ['patient', 'observation'],
    params: { ...filters(), ...chosen(), group_by: { type: 'choice', options: ['gender', 'age_band'], default: 'gender', label: 'Group by', labels: { gender: 'recorded gender', age_band: 'age band' } }, band_size: bandWidths },
    example, notes: NUMBER_NOTES,
    check: p => p.band_size && p.group_by !== 'age_band' ? { path: 'parameters.band_size', message: 'The age band width only applies when grouping by age band.' } : null,
    english: 'What are the mean and median {measure} results in {unit} among {population}[, recorded as {gender}][, {age}], grouped by {group_by}[, in {band_size} age bands]?',
    ctes: t => obs(`${measure(t)} AND ${inUnit(t)}`),
    sql: t => {
      const bands = t.param('group_by') === 'age_band', size = t.param('band_size');
      const n = bands ? t.bind(Number(size || 10)) + '::int' : null;
      const group = bands ? `CASE WHEN age IS NULL THEN 'unknown' ELSE (age / ${n} * ${n})::text || '–' || (age / ${n} * ${n} + ${n} - 1)::text END AS age_band` : `coalesce(gender, 'unknown') AS gender`;
      return `SELECT ${group}, count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests,
  round(avg(value), 2) AS mean, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY value))::numeric, 2) AS median
FROM obs JOIN pop USING (patient_id) GROUP BY 1 ORDER BY ${bands ? 'min(age) NULLS LAST' : '1'}`;
    }
  },
  {
    id: 'test-trend', version: 1, title: 'Trend of a test result over time', category: 'Tests',
    description: 'The mean and median of the numeric results of one test, in one unit, for each month, quarter or year. Periods with no result are not listed.',
    unit: 'patients', grain: 'group', requires: ['patient', { domain: 'observation', dates: true }], dates: true,
    params: { ...filters(), ...chosen(), interval: { type: 'choice', options: Object.keys(INTERVAL_FORMATS), default: 'month', label: 'One row per' }, period: { type: 'period', label: 'Period' } },
    example,
    notes: [...NUMBER_NOTES, 'Results without a date are left out. Different patients may be tested in different periods, so a change between rows is not a change in any one patient.'],
    english: 'What are the mean and median {measure} results in {unit} for each {interval} among {population}[, recorded as {gender}][, {age}][, {period}]?',
    ctes: t => obs(`${measure(t)} AND ${inUnit(t)} AND ${during(t)}`, true),
    sql: t => `SELECT to_char(effective_date, ${t.bind(INTERVAL_FORMATS[t.param('interval') || 'month'])}::text) AS period, count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests,
  round(avg(value), 2) AS mean, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY value))::numeric, 2) AS median
FROM obs GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'tests-per-patient', version: 1, title: 'Number of tests per patient', category: 'Tests',
    description: 'How many patients had 0, 1, 2 ... test results in a period, for one test or for all tests.',
    unit: 'patients', denominator: 'Percentages are of all the patients in the population, including those with no result.', grain: 'group',
    requires: ['patient', { domain: 'observation', dates: true }], dates: true,
    params: { ...filters(), measure: { type: 'concept', domain: 'observation', label: 'Test (leave empty for all tests)', any: 'any test' },
      period: { type: 'period', required: true, default: { kind: 'relative', value: 12, unit: 'month' }, label: 'Period' } },
    notes: ['Results without a date or a test code are left out. No result recorded does not mean that no test was done.'],
    english: 'How many results of {measure} did each of the {population}[, recorded as {gender}][, {age}] have {period}?',
    ctes: t => `${obs(`${t.param('measure') ? measure(t) + ' AND ' : ''}${during(t)}`, true)},
per AS (SELECT pop.patient_id, count(obs.patient_id)::int AS tests FROM pop LEFT JOIN obs USING (patient_id) GROUP BY 1)`,
    sql: () => `SELECT tests AS tests_per_patient, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM per GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'reading-interval', version: 1, title: 'Time between readings of a test', category: 'Tests',
    description: 'For one test, how long the gaps between a patient\'s consecutive readings are, compared with a target interval in hours (for example 6-hourly temperature). Gaps are grouped as within the target, up to twice the target, and longer; patients with a single reading are shown on their own.',
    unit: 'patients', grain: 'group', requires: ['patient', { domain: 'observation', dates: true }], dates: true,
    params: { ...filters(), measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
      interval_hours: { type: 'integer', min: 1, max: 8760, default: 6, label: 'Target interval (hours)' }, period: { type: 'period', label: 'Period' } },
    example: { measure: example.measure },
    notes: ['Only readings that carry a time of day are used: a reading with a date alone says nothing about the hours between it and the next, so it is left out. Times are compared as recorded, without time-zone correction.',
      'Gaps are counted between consecutive readings of one patient; a missing reading makes a long gap, not a short one. A gap in the record is not proof that no reading was taken.'],
    english: 'How far apart in time were consecutive {measure} readings of {population}[, recorded as {gender}][, {age}][, {period}], compared with every {interval_hours} hours?',
    ctes: t => `${obs(`${measure(t)} AND ${during(t)} AND j->>'effectiveDateTime' ~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}'`, true)},
gaps AS (SELECT patient_id, effective_date - lag(effective_date) OVER (PARTITION BY patient_id ORDER BY effective_date) AS gap, count(*) OVER (PARTITION BY patient_id) AS n FROM obs)`,
    sql: t => { const h = t.bind(t.param('interval_hours')); return `SELECT CASE WHEN gap IS NULL THEN 'only one reading' WHEN gap <= make_interval(hours => ${h}::int) THEN 'within ' || ${h}::int || ' hours'
  WHEN gap <= make_interval(hours => 2 * ${h}::int) THEN 'up to ' || 2 * ${h}::int || ' hours' ELSE 'longer than ' || 2 * ${h}::int || ' hours' END AS gap_between_readings,
  count(gap)::int AS gaps, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(gap) / nullif(sum(count(gap)) OVER (), 0), 1) AS percent,
  round((extract(epoch FROM percentile_cont(0.5) WITHIN GROUP (ORDER BY gap)) / 3600)::numeric, 1) AS median_gap_hours
FROM gaps WHERE gap IS NOT NULL OR n = 1 GROUP BY 1 ORDER BY min(gap) NULLS FIRST`; }
  },
  {
    id: 'diagnosis-test-coverage', version: 1, title: 'Patients with a test in a period', category: 'Tests',
    description: 'How many of the patients in the population have at least one result of one test in a period (the last 12 months by default), and how many have none. On a population by diagnosis this is a screening or follow-up check, for example HbA1c in the last year.',
    unit: 'patients', denominator: 'The percentage is of all the patients in the population, with or without the test.', grain: 'patient',
    requires: ['patient', { domain: 'observation', dates: true }], dates: true,
    params: { ...filters(), measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
      period: { type: 'period', required: true, default: { kind: 'relative', value: 12, unit: 'month' }, label: 'Period' } },
    example: { measure: example.measure },
    notes: ['Results without a date are left out. No result recorded does not mean that no test was done. Any result of the test counts, whatever its value or unit.'],
    english: 'How many of the {population}[, recorded as {gender}][, {age}] had at least one {measure} result {period}?',
    ctes: t => obs(`${measure(t)} AND ${during(t)}`, true),
    sql: () => `SELECT (SELECT count(*) FROM pop)::int AS patients, count(DISTINCT patient_id)::int AS with_test,
  (SELECT count(*) FROM pop)::int - count(DISTINCT patient_id)::int AS without_test,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1) AS percent
FROM obs`
  }
];
