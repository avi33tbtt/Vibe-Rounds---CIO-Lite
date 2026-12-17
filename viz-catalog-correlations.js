'use strict';
// Visualization templates, category I part 3 (blueprint nos. 127-130): how test results go together. Same definition format as
// viz-catalog-people.js. A test is its code system and code, in the unit most patients have it in: units are never mixed.
// Each patient counts once for a test, by the mean of their results.
const { filters } = require('./tpl-catalog-people');
const abnormal = require('./tpl-catalog-ranges').find(d => d.id === 'abnormal-results');

const CATEGORY = 'Clinical relationships';
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const NAME = `coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')`;
const NOTE = 'Results without a number are left out. A patient’s results of one test are averaged. A pattern does not show that one thing causes the other.';
const count = (n, max, label) => ({ type: 'integer', min: 2, max, default: n, label });

// the steps `r` (one row per patient and result), `named` (the most common tests, each in its main unit) and `pv` (one mean per patient and test)
const tests = t => `r AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, unit, value, name FROM (
  SELECT patient_id, btrim(code) AS code, coalesce(code_system, '') AS code_system, coalesce(btrim(unit), '') AS unit, value, ${NAME} AS name,
    coalesce(j->>'id', j::text) AS k
  FROM ob WHERE code IS NOT NULL AND value IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k),
by_unit AS (SELECT code_system, code, unit, mode() WITHIN GROUP (ORDER BY name) AS name, count(DISTINCT patient_id) AS n FROM r GROUP BY 1, 2, 3),
main AS (SELECT DISTINCT ON (code_system, code) * FROM by_unit ORDER BY code_system, code, n DESC, unit),
best AS (SELECT * FROM main ORDER BY n DESC, code, code_system LIMIT ${t.bind(Number(t.param('top')))}::int),
named AS (SELECT concat_ws('|', code_system, code) AS k, code_system, code, unit, n,
  CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END || CASE WHEN unit <> '' THEN ' (' || unit || ')' ELSE '' END AS label FROM best),
pv AS (SELECT r.patient_id, n.k, n.label, n.n, avg(r.value) AS v FROM r JOIN named n ON n.code = r.code AND n.code_system = r.code_system AND n.unit = r.unit GROUP BY 1, 2, 3, 4)`;

const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'matrix', unit: 'patients', grain: 'group',
  requires: ['patient', 'observation'], limitations: [NOTE], ...def });

const chosen = () => ({ ...filters(), measure: abnormal.params.measure, unit: abnormal.params.unit });

module.exports = [
  own(127, 'viz-lab-correlation', 'Laboratory correlation matrix', {
    params: { ...filters(), top: count(8, 20, 'How many tests') },
    description: 'For the most common tests, how closely the results of each pair go together across patients, from −1 (one rises as the other falls) through 0 (no straight-line pattern) to 1 (they rise together).',
    limitations: [NOTE, 'Pearson correlation of each patient’s mean result, for patients with both tests. A pair with fewer than 10 such patients is left blank. It sees straight-line patterns only, and outliers can move it a lot. Vital signs count as tests.'],
    english: 'How closely do the results of the {top} most common tests go together among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => tests(t),
    sql: () => `SELECT x.label AS test_a, y.label AS test_b, CASE WHEN count(b.v) >= 10 THEN round(corr(a.v, b.v)::numeric, 2) END AS correlation, count(b.v)::int AS patients
FROM named x CROSS JOIN named y LEFT JOIN pv a ON a.k = x.k LEFT JOIN pv b ON b.k = y.k AND b.patient_id = a.patient_id
GROUP BY x.label, y.label, x.n, y.n ORDER BY x.n DESC, x.label, y.n DESC, y.label`,
    mapping: { chart: 'correlation', labels: ['test_b'], group: 'test_a', values: ['correlation'], valueTitle: 'Correlation' }
  }),
  own(128, 'viz-lab-scatter-matrix', 'Multi-variable clinical correlation', {
    params: { ...filters(), top: count(4, 6, 'How many tests') }, unit: 'points',
    description: 'For the most common tests, every pair plotted against each other, one dot for each patient with results of at least two of them.',
    limitations: [NOTE, 'Each dot is one patient’s mean results, and no patient is named. At most 500 patients are drawn, those with the most of the chosen tests first. Vital signs count as tests.'],
    english: 'How do the results of the {top} most common tests go together, patient by patient, among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => `${tests(t)},
pick AS (SELECT patient_id, row_number() OVER (ORDER BY count(*) DESC, patient_id) AS point FROM pv GROUP BY patient_id HAVING count(*) >= 2 ORDER BY 2 LIMIT 500)`,
    sql: () => `SELECT p.point::text AS point, v.label AS test, round(v.v::numeric, 2) AS value FROM pv v JOIN pick p ON p.patient_id = v.patient_id ORDER BY p.point, v.n DESC, v.label`,
    mapping: { chart: 'scattermatrix', labels: ['test'], group: 'point', values: ['value'], valueTitle: 'Result' }
  }),
  own(129, 'viz-age-vs-test', 'Age versus clinical parameter', {
    params: chosen(), example: abnormal.example, unit: 'patients',
    description: 'One dot for each patient: their age against their mean result of one test.',
    limitations: [NOTE, 'Age is in whole years at the latest clinical date in the data, not at the time of the result. Patients with no birth date are left out. At most 2,000 patients are drawn.'],
    english: 'How does {measure} in {unit} go with age among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => { const m = t.param('measure'); return `obs AS (SELECT patient_id, avg(value) AS value FROM (SELECT DISTINCT ON (patient_id, k) patient_id, value FROM (
  SELECT patient_id, value, coalesce(j->>'id', j::text) AS k FROM ob
  WHERE btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text
    AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k) d GROUP BY 1)`; },
    sql: () => `SELECT p.age, round(o.value::numeric, 2) AS result FROM obs o JOIN pop p ON p.patient_id = o.patient_id WHERE p.age IS NOT NULL ORDER BY p.patient_id LIMIT 2000`,
    mapping: { chart: 'scatter', values: ['age', 'result'] }
  }),
  // the same chart as no. 42, listed under both numbers as the blueprint has it
  (d => ({ ...d, id: 'viz-test-vs-test', number: 130, title: 'Clinical parameter versus another parameter' }))(require('./viz-catalog-tests').find(v => v.number === 42))
];
