'use strict';
// Analytics templates about diagnoses (blueprint §11, nos. 5 to 8 and 25). Same definition format as tpl-catalog-people.js.
// They read the view dx (source codes). A diagnosis is chosen as its code system + code; the name is for people. A patient
// is counted once however many times the diagnosis is recorded, and the gender and age filters of `pop` apply.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const share = 'round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1)';
// the chosen diagnosis as a condition on dx: code and system are bound values; a missing system matches a missing system
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const same = (a, b) => a.code === b.code && (a.system || null) === (b.system || null);
const concept = label => ({ type: 'concept', domain: 'diagnosis', required: true, label });
const sample = (code, display) => ({ domain: 'diagnosis', system: 'http://snomed.info/sct', code, display });

module.exports = [
  {
    id: 'diagnosis-frequency', version: 1, limitations: ['Recorded diagnoses at any time, by source code. Records without a code are left out, and the same condition under two code systems is listed twice.'], title: 'Most common diagnoses', category: 'Diagnoses',
    description: 'The diagnoses recorded for the most patients: code system, code, name, number of patients and their share of the population.',
    unit: 'patients', denominator: 'Percentages are of all the patients in the population, with or without the diagnosis.', grain: 'group',
    requires: ['patient', 'diagnosis'],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many diagnoses to show' } },
    english: 'What are the {top} most common diagnoses recorded for {population}[, recorded as {gender}][, {age}]?',
    sql: t => `SELECT code_system AS system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${NAME}) AS display,
  count(DISTINCT patient_id)::int AS patients, ${share} AS percent
FROM dx WHERE code IS NOT NULL AND ${inPop}
GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int`
  },
  {
    id: 'patients-with-diagnosis', version: 1, limitations: ['Matches the chosen code and code system only, at any time. Related codes are not included.'], title: 'Patients with a diagnosis', category: 'Diagnoses',
    description: 'How many patients have a recorded diagnosis of the one you choose, and their share of the population. A diagnosis that is not recorded is not counted as absent.',
    unit: 'patients', denominator: 'The percentage is of all the patients in the population.', grain: 'patient',
    requires: ['patient', 'diagnosis'],
    params: { ...filters(), diagnosis: concept('Diagnosis') },
    example: { diagnosis: sample('44054006', 'Diabetes') },
    english: 'How many {population}[, recorded as {gender}][, {age}] have a recorded diagnosis of {diagnosis}?',
    sql: t => `SELECT count(DISTINCT patient_id)::int AS patients, ${share} AS percent
FROM dx WHERE ${is(t, 'diagnosis')} AND ${inPop}`
  },
  {
    id: 'patients-with-two-diagnoses', version: 1, limitations: ['Matches the chosen codes only. Having both at any time does not mean at the same time, or that one led to the other.'], title: 'Patients with two diagnoses', category: 'Diagnoses',
    description: 'How many patients have a recorded diagnosis of both of the two you choose (at any time), and their share of the population.',
    unit: 'patients', denominator: 'The percentage is of all the patients in the population.', grain: 'patient',
    requires: ['patient', 'diagnosis'],
    params: { ...filters(), diagnosis_a: concept('First diagnosis'), diagnosis_b: concept('Second diagnosis') },
    example: { diagnosis_a: sample('44054006', 'Diabetes'), diagnosis_b: sample('38341003', 'Hypertension') },
    check: p => p.diagnosis_a && p.diagnosis_b && same(p.diagnosis_a, p.diagnosis_b) ? { path: 'parameters.diagnosis_b', message: 'Choose two different diagnoses.' } : null,
    english: 'How many {population}[, recorded as {gender}][, {age}] have a recorded diagnosis of both {diagnosis_a} and {diagnosis_b}?',
    sql: t => `SELECT count(DISTINCT patient_id)::int AS patients, ${share} AS percent
FROM pop WHERE patient_id IN (SELECT patient_id FROM dx WHERE ${is(t, 'diagnosis_a')})
  AND patient_id IN (SELECT patient_id FROM dx WHERE ${is(t, 'diagnosis_b')})`
  },
  {
    id: 'co-occurring-diagnoses', version: 1, title: 'Diagnoses found together', category: 'Diagnoses',
    limitations: ['Both diagnoses are recorded at any time, not necessarily together, and this does not show that one led to the other.', 'Common diagnoses appear often because they are common. It depends on how completely diagnoses are coded.'],
    description: 'For patients with the diagnosis you choose, the other diagnoses recorded for the most of them.',
    unit: 'patients', denominator: 'Percentages are of the patients who have the chosen diagnosis.', grain: 'group',
    requires: ['patient', 'diagnosis'],
    params: { ...filters(), diagnosis: concept('Diagnosis'), top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many other diagnoses to show' } },
    example: { diagnosis: sample('44054006', 'Diabetes') },
    english: 'What are the {top} most common other diagnoses among {population}[, recorded as {gender}][, {age}] with a recorded diagnosis of {diagnosis}?',
    // every value of the chosen diagnosis is bound once, in the step `has`
    ctes: t => `has AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis')} AND ${inPop}),
chosen AS (SELECT DISTINCT btrim(code) AS code, code_system FROM dx WHERE ${is(t, 'diagnosis')})`,
    sql: t => `SELECT code_system AS system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${NAME}) AS display,
  count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM has), 0), 1) AS percent
FROM dx WHERE code IS NOT NULL AND patient_id IN (SELECT patient_id FROM has)
  AND NOT EXISTS (SELECT 1 FROM chosen c WHERE c.code = btrim(dx.code) AND c.code_system IS NOT DISTINCT FROM dx.code_system)
GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int`
  },
  {
    id: 'cohort-a-vs-b', version: 1, title: 'Compare group A with group B', category: 'Comparison',
    limitations: ['The groups are defined here by one diagnosis each; saved cohorts are not compared. An active cohort limits both groups.', 'The groups are not matched or adjusted: a difference in age or gender does not show a cause.'],
    description: 'Splits the population into patients with diagnosis A only, B only, both and neither, with their number, share, mean age and share recorded as female.',
    unit: 'patients', denominator: 'Percentages in the percent column are of all the patients in the population.', grain: 'group',
    requires: ['patient', 'diagnosis'],
    params: { ...filters(), diagnosis_a: concept('Group A: diagnosis'), diagnosis_b: concept('Group B: diagnosis') },
    example: { diagnosis_a: sample('44054006', 'Diabetes'), diagnosis_b: sample('38341003', 'Hypertension') },
    check: p => p.diagnosis_a && p.diagnosis_b && same(p.diagnosis_a, p.diagnosis_b) ? { path: 'parameters.diagnosis_b', message: 'Choose two different diagnoses.' } : null,
    english: 'How do {population}[, recorded as {gender}][, {age}] compare between group A (with {diagnosis_a}) and group B (with {diagnosis_b})?',
    ctes: t => `a AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis_a')}),
b AS (SELECT DISTINCT patient_id FROM dx WHERE ${is(t, 'diagnosis_b')}),
grp AS (SELECT patient_id, gender, age, CASE WHEN patient_id IN (SELECT patient_id FROM a)
    THEN CASE WHEN patient_id IN (SELECT patient_id FROM b) THEN 'both A and B' ELSE 'A only' END
    ELSE CASE WHEN patient_id IN (SELECT patient_id FROM b) THEN 'B only' ELSE 'neither recorded' END END AS grp FROM pop)`,
    sql: () => `SELECT grp AS comparison_group, count(DISTINCT patient_id)::int AS patients, ${share} AS percent,
  round(avg(age), 1) AS mean_age, round(100.0 * count(DISTINCT patient_id) FILTER (WHERE gender = 'female') / count(DISTINCT patient_id), 1) AS percent_female
FROM grp GROUP BY 1 ORDER BY 1`
  }
];
