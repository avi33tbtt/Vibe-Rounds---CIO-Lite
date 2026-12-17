'use strict';
// Analytics templates about tests (observations; blueprint §11, nos. 9 to 11). Same definition format as the others.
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
const obs = where => `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, value, unit, j FROM (
  SELECT patient_id, btrim(code) AS code, code_system, value, btrim(unit) AS unit, j, ${KEY} AS k FROM ob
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
const NUMBER_NOTES = ['Results without a number are left out. Every result counts once, so a patient with several results counts several times.'];

module.exports = [
  {
    id: 'test-frequency', version: 1, title: 'Most common tests', category: 'Tests',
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
  }
];
