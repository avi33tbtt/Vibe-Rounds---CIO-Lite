'use strict';
// Comparison templates (task P06; blueprint §10 family 15). Same definition format as the others. Views dx, ob, rx, en.
// Group A is the patients with diagnosis A, group B the patients with diagnosis B. Patients with both are left out of both,
// so the two groups never overlap. The groups are not matched or adjusted: a difference does not show a cause. A record
// imported into two batches of a group counts once (one row per patient and record).
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const same = (a, b) => a.code === b.code && (a.system || null) === (b.system || null);
const diagnosis = label => ({ type: 'concept', domain: 'diagnosis', required: true, label });
const sample = (code, display) => ({ domain: 'diagnosis', system: 'http://snomed.info/sct', code, display });
const GROUPS = { diagnosis_a: sample('44054006', 'Diabetes'), diagnosis_b: sample('38341003', 'Hypertension') };
const NAME = `coalesce(j->'medicationCodeableConcept'->'coding'->0->>'display', j->'medicationCodeableConcept'->>'text')`;
const OBS_KEY = `coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit))`;
const LIMIT = 'The groups are defined by one diagnosis each; patients with both are left out of both. The groups are not matched or adjusted: a difference in age, gender or care does not show a cause.';
const twoGroups = { diagnosis_a: diagnosis('Group A: diagnosis'), diagnosis_b: diagnosis('Group B: diagnosis') };
const differ = p => p.diagnosis_a && p.diagnosis_b && same(p.diagnosis_a, p.diagnosis_b) ? { path: 'parameters.diagnosis_b', message: 'Choose two different diagnoses.' } : null;

// the step grp: one row per patient in group A only or group B only
const groups = t => `ga AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis_a')} AND ${inPop}),
gb AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis_b')} AND ${inPop}),
grp AS (SELECT patient_id, 'A only' AS grp FROM ga WHERE patient_id NOT IN (SELECT patient_id FROM gb)
  UNION ALL SELECT patient_id, 'B only' FROM gb WHERE patient_id NOT IN (SELECT patient_id FROM ga))`;

// one condition on the date column `day`, for the period chosen under `key` (relative periods end on the as-of date)
const within = (t, key) => {
  const p = t.param(key);
  if (p.kind === 'absolute') return `day BETWEEN ${t.bind(p.from)}::date AND ${t.bind(p.to)}::date`;
  return `day > ((SELECT d FROM ref) - ${t.bind(`${p.value} ${p.unit}`)}::interval)::date AND day <= (SELECT d FROM ref)`;
};

module.exports = [
  {
    id: 'compare-test-groups', version: 1, title: 'Compare a test result between two groups', category: 'Comparison',
    description: 'For patients with diagnosis A only and diagnosis B only: the number of patients and tests, and the mean, median, standard deviation, lowest and highest result of one test in one unit, with the difference of the means.',
    limitations: [LIMIT, 'Every result counts once, so patients tested often weigh more. Results without a number, or in another unit, are left out; units are never converted.'],
    unit: 'patients', grain: 'group', requires: ['patient', 'diagnosis', 'observation'],
    params: {
      ...filters(), ...twoGroups,
      measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
      unit: { type: 'value', required: true, source: 'observation-units', for: 'measure', label: 'Unit' }
    },
    example: { ...GROUPS, measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' }, unit: '%' },
    check: differ,
    english: 'How do {measure} results in {unit} compare between group A (with {diagnosis_a} only) and group B (with {diagnosis_b} only) among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${groups(t)},
obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, value FROM (
  SELECT patient_id, value, ${OBS_KEY} AS k FROM ob
  WHERE code IS NOT NULL AND ${is(t, 'measure')} AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k)`,
    sql: () => `SELECT comparison_group, patients, tests, mean, median, std_dev, lowest, highest,
  round(mean - max(mean) FILTER (WHERE comparison_group = 'A only') OVER (), 2) AS mean_minus_group_a
FROM (SELECT grp AS comparison_group, count(DISTINCT patient_id)::int AS patients, count(*)::int AS tests, round(avg(value), 2) AS mean,
    round((percentile_cont(0.5) WITHIN GROUP (ORDER BY value))::numeric, 2) AS median, round(stddev_samp(value), 2) AS std_dev, min(value) AS lowest, max(value) AS highest
  FROM obs JOIN grp USING (patient_id) GROUP BY 1) s ORDER BY 1`
  },
  {
    id: 'compare-medications-groups', version: 1, title: 'Compare medications between two groups', category: 'Comparison',
    description: 'For patients with diagnosis A only and diagnosis B only: the medications recorded for most of them, with the share of each group that has each one and the difference in percentage points.',
    limitations: [LIMIT, 'A medication is listed by its source code; the same medicine under two codes is listed twice. A missing record does not show that the medicine was not given.'],
    unit: 'patients', denominator: 'Each percentage is of its own group.', grain: 'group', requires: ['patient', 'diagnosis', 'medication'],
    params: { ...filters(), ...twoGroups, top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many medications to show' } },
    example: GROUPS, check: differ,
    english: 'Which {top} medications are most often recorded for group A (with {diagnosis_a} only) and group B (with {diagnosis_b} only) among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${groups(t)},
med AS (SELECT patient_id, btrim(code) AS code, code_system, max(${NAME}) AS name FROM rx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3)`,
    sql: t => `SELECT system, code, medication, patients_a, patients_b, percent_a, percent_b, round(percent_a - percent_b, 1) AS difference_points
FROM (SELECT m.code_system AS system, m.code, max(m.name) AS medication,
    count(DISTINCT m.patient_id) FILTER (WHERE g.grp = 'A only')::int AS patients_a, count(DISTINCT m.patient_id) FILTER (WHERE g.grp = 'B only')::int AS patients_b,
    round(100.0 * count(DISTINCT m.patient_id) FILTER (WHERE g.grp = 'A only') / nullif((SELECT count(*) FROM grp WHERE grp = 'A only'), 0), 1) AS percent_a,
    round(100.0 * count(DISTINCT m.patient_id) FILTER (WHERE g.grp = 'B only') / nullif((SELECT count(*) FROM grp WHERE grp = 'B only'), 0), 1) AS percent_b
  FROM med m JOIN grp g USING (patient_id) GROUP BY m.code_system, m.code ORDER BY count(DISTINCT m.patient_id) DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int) s
ORDER BY patients_a + patients_b DESC, code, system`
  },
  {
    id: 'compare-encounters-groups', version: 1, title: 'Compare encounters between two groups', category: 'Comparison',
    description: 'For patients with diagnosis A only and diagnosis B only: the number of patients, the share with at least one encounter, the number of encounters, and the mean and median per patient.',
    limitations: [LIMIT, 'Patients with no encounter are included and count as zero, which also means they may simply not have been imported.'],
    unit: 'patients', grain: 'group', requires: ['patient', 'diagnosis', 'encounter'],
    params: { ...filters(), ...twoGroups }, example: GROUPS, check: differ,
    english: 'How many encounters per patient are recorded for group A (with {diagnosis_a} only) and group B (with {diagnosis_b} only) among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${groups(t)},
enc AS (SELECT DISTINCT ON (patient_id, k) patient_id FROM (SELECT patient_id, coalesce(j->>'id', j::text) AS k FROM en WHERE ${inPop}) s ORDER BY patient_id, k),
per AS (SELECT grp.grp, grp.patient_id, count(enc.patient_id) AS n FROM grp LEFT JOIN enc ON enc.patient_id = grp.patient_id GROUP BY 1, 2)`,
    sql: () => `SELECT grp AS comparison_group, count(*)::int AS patients, count(*) FILTER (WHERE n > 0)::int AS with_encounter,
  round(100.0 * count(*) FILTER (WHERE n > 0) / count(*), 1) AS percent_with_encounter, sum(n)::int AS encounters,
  round(avg(n), 2) AS mean_per_patient, round((percentile_cont(0.5) WITHIN GROUP (ORDER BY n))::numeric, 1) AS median_per_patient
FROM per GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'compare-encounters-periods', version: 1, title: 'Compare encounters between two periods', category: 'Comparison',
    description: 'For each encounter type: the encounters and patients in period 1 and in period 2, the difference and the change in percent.',
    limitations: ['Encounters are placed by their start date; those without one are left out. If the periods overlap, an encounter in both counts in both. The two periods may differ in length, so compare counts only when they are the same length.', 'Percent change is empty when period 1 has none.'],
    unit: 'encounters', grain: 'group', requires: ['patient', { domain: 'encounter', dates: true }], dates: true,
    params: { ...filters(), period_a: { type: 'period', required: true, label: 'Period 1' }, period_b: { type: 'period', required: true, label: 'Period 2' } },
    example: { period_a: { kind: 'absolute', from: '2025-01-01', to: '2025-06-30' }, period_b: { kind: 'absolute', from: '2025-07-01', to: '2025-12-31' } },
    check: p => { const a = p.period_a, b = p.period_b; return a && b && JSON.stringify(a) === JSON.stringify(b) ? { path: 'parameters.period_b', message: 'Choose two different periods.' } : null; },
    english: 'How do the encounters of each type recorded for {population}[, recorded as {gender}][, {age}] differ between period 1 ({period_a}) and period 2 ({period_b})?',
    ctes: t => `enc AS (SELECT DISTINCT ON (patient_id, k) patient_id, btrim(cls) AS cls, day FROM (
  SELECT patient_id, cls, start_date::date AS day, coalesce(j->>'id', j::text) AS k FROM en WHERE start_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k),
flag AS (SELECT patient_id, cls, ${within(t, 'period_a')} AS in_a, ${within(t, 'period_b')} AS in_b FROM enc)`,
    sql: () => `SELECT encounter_type, encounters_period_1, encounters_period_2, encounters_period_2 - encounters_period_1 AS difference,
  round(100.0 * (encounters_period_2 - encounters_period_1) / nullif(encounters_period_1, 0), 1) AS percent_change, patients_period_1, patients_period_2
FROM (SELECT coalesce(nullif(cls, ''), 'unknown') AS encounter_type, count(*) FILTER (WHERE in_a)::int AS encounters_period_1, count(*) FILTER (WHERE in_b)::int AS encounters_period_2,
    count(DISTINCT patient_id) FILTER (WHERE in_a)::int AS patients_period_1, count(DISTINCT patient_id) FILTER (WHERE in_b)::int AS patients_period_2
  FROM flag GROUP BY 1) s WHERE encounters_period_1 + encounters_period_2 > 0 ORDER BY encounters_period_1 + encounters_period_2 DESC, 1`
  }
];

module.exports.shared = { filters, groups, differ, twoGroups, GROUPS };
