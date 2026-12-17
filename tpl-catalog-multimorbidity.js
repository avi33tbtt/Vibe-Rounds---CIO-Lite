'use strict';
// Multimorbidity templates (task P03; blueprint §10 family 11). Same definition format as the others; view dx.
// A diagnosis is its code system + code; a patient counts once however often it is recorded.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const D = `d AS (SELECT patient_id, btrim(code) AS code, code_system, concat_ws('|', code_system, btrim(code)) AS k, max(${NAME}) AS name FROM dx WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3)`;
const share = total => `round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM ${total}), 0), 1)`;

const combos = ({ id, title, n, description }) => {
  const x = ['a', 'b', 'c'].slice(0, n);
  return {
    id, version: 1, title, category: 'Multimorbidity', description,
    limitations: ['Recorded at any time, not necessarily at the same time. Acute and resolved conditions are included.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population.', grain: 'group', requires: ['patient', 'diagnosis'],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 100, default: 20, label: 'How many combinations to show' } },
    english: `What are the {top} most common combinations of ${n === 2 ? 'two' : 'three'} diagnoses among {population}[, recorded as {gender}][, {age}]?`,
    ctes: () => `${D},
combo AS (SELECT a.patient_id, ${x.map(v => `${v}.k AS k_${v}, ${v}.name AS name_${v}, ${v}.code AS code_${v}`).join(', ')}
  FROM d a ${x.slice(1).map((v, i) => `JOIN d ${v} ON ${v}.patient_id = a.patient_id AND ${x[i]}.k < ${v}.k`).join(' ')})`,
    sql: t => `SELECT ${x.map(v => `max(code_${v}) AS code_${v}, max(name_${v}) AS diagnosis_${v}`).join(', ')}, count(DISTINCT patient_id)::int AS patients, ${share('pop')} AS percent
FROM combo GROUP BY ${x.map(v => 'k_' + v).join(', ')} ORDER BY ${2 * n + 1} DESC, ${x.map((v, i) => 2 * i + 1).join(', ')} LIMIT ${t.bind(t.param('top'))}::int`
  };
};

const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const concept = label => ({ type: 'concept', domain: 'diagnosis', required: true, label });
const sample = (code, display) => ({ domain: 'diagnosis', system: 'http://snomed.info/sct', code, display });

module.exports = [
  combos({ id: 'diagnosis-pairs', title: 'Most common diagnosis pairs', n: 2, description: 'The pairs of diagnoses recorded for the most patients.' }),
  combos({ id: 'diagnosis-triples', title: 'Most common combinations of three diagnoses', n: 3, description: 'The sets of three diagnoses recorded for the most patients.' }),
  {
    id: 'diagnosis-order', version: 1, title: 'Which of two diagnoses came first', category: 'Multimorbidity',
    description: 'For patients with both diagnoses, both dated, which one was recorded first.',
    limitations: ['The first recorded date is not necessarily the true onset, and order does not show that one led to the other.'],
    unit: 'patients', denominator: 'Percentages are of patients with a dated record of both.', grain: 'group',
    requires: ['patient', { domain: 'diagnosis', dates: true }], dates: true,
    params: { ...filters(), diagnosis_a: concept('Diagnosis A'), diagnosis_b: concept('Diagnosis B') },
    example: { diagnosis_a: sample('44054006', 'Diabetes'), diagnosis_b: sample('38341003', 'Hypertension') },
    check: p => p.diagnosis_a && p.diagnosis_b && p.diagnosis_a.code === p.diagnosis_b.code && (p.diagnosis_a.system || null) === (p.diagnosis_b.system || null) ? { path: 'parameters.diagnosis_b', message: 'Choose two different diagnoses.' } : null,
    english: 'Among {population}[, recorded as {gender}][, {age}], which was recorded first: {diagnosis_a} or {diagnosis_b}?',
    ctes: t => `a AS (SELECT patient_id, min(onset_date)::date AS day FROM dx WHERE ${is(t, 'diagnosis_a')} AND onset_date IS NOT NULL AND ${inPop} GROUP BY 1),
b AS (SELECT patient_id, min(onset_date)::date AS day FROM dx WHERE ${is(t, 'diagnosis_b')} AND onset_date IS NOT NULL GROUP BY 1),
o AS (SELECT a.patient_id, CASE WHEN a.day < b.day THEN 'A first' WHEN a.day > b.day THEN 'B first' ELSE 'same day' END AS first_recorded FROM a JOIN b ON b.patient_id = a.patient_id)`,
    sql: () => `SELECT first_recorded, count(DISTINCT patient_id)::int AS patients, ${share('o')} AS percent FROM o GROUP BY 1 ORDER BY 1`
  }
];
