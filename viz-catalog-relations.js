'use strict';
// Visualization templates, category I part 1 (blueprint nos. 121, 122, 125, 126, 131): which diagnoses, procedures and
// medications are recorded for the same patients. Same definition format as viz-catalog-people.js. A patient counts once for
// a diagnosis however often it is recorded, and the same record imported twice changes nothing.
const { filters } = require('./tpl-catalog-people');

const CATEGORY = 'Clinical relationships';
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const concept = field => `coalesce(j->'${field}'->'coding'->0->>'display', j->'${field}'->>'text')`;
const NOTE = 'Both recorded at any time, not necessarily together or in this order. Acute and resolved conditions are included. Recorded together does not mean one causes the other.';
const count = (n, max, label) => ({ type: 'integer', min: 2, max, default: n, label });

// as the steps `has`, `best` and `named`: the most common items of one view (patients with at least one record), each with a
// name that is made unique where two items share one. k is the code system and code together.
const items = (view, field, name, param) => t => `${name}_has AS (SELECT patient_id, btrim(code) AS code, code_system, concat_ws('|', code_system, btrim(code)) AS k, max(${concept(field)}) AS name
  FROM ${view} WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3),
${name}_best AS (SELECT k, code, max(name) AS name, count(*) AS n FROM ${name}_has GROUP BY 1, 2 ORDER BY 4 DESC, 1 LIMIT ${t.bind(Number(t.param(param)))}::int),
${name}_named AS (SELECT k, n, CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END AS label FROM ${name}_best)`;

const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'matrix', unit: 'patients', grain: 'group',
  requires: ['patient', 'diagnosis'], limitations: [NOTE], ...def, params: def.params || { ...filters(), top: count(12, 30, 'How many diagnoses') } });

// patients with each pair of the most common diagnoses (a diagnosis with itself is its own patients)
const pairs = `pairs AS (SELECT a.k AS ka, b.k AS kb, count(*)::int AS n FROM dx_has a JOIN dx_has b ON b.patient_id = a.patient_id
  WHERE a.k IN (SELECT k FROM dx_named) AND b.k IN (SELECT k FROM dx_named) GROUP BY 1, 2)`;
const grid = value => `SELECT a.label AS diagnosis_with, b.label AS also_has, ${value} FROM dx_named a CROSS JOIN dx_named b
LEFT JOIN pairs p ON p.ka = a.k AND p.kb = b.k ORDER BY a.n DESC, a.label, b.n DESC, b.label`;

const from = (number, id, title, template, mapping) => ({ id, number, version: 1, title, category: CATEGORY, family: 'network', source: { template }, mapping });

module.exports = [
  own(121, 'viz-diagnosis-cooccurrence', 'Diagnosis co-occurrence matrix', {
    description: 'For the most common diagnoses, how many patients have each pair. The diagonal is all the patients with that diagnosis.',
    english: 'How many patients of {population}[, recorded as {gender}][, {age}] have each pair of the {top} most common diagnoses?',
    ctes: t => `${items('dx', 'code', 'dx', 'top')(t)},\n${pairs}`,
    sql: () => grid('coalesce(p.n, 0) AS patients'),
    mapping: { chart: 'heatmap', labels: ['also_has'], group: 'diagnosis_with', values: ['patients'], valueTitle: 'Patients with both' }
  }),
  own(122, 'viz-diagnosis-network', 'Diagnosis relationship network', {
    family: 'network', description: 'The most common diagnoses as dots, with a line between two when patients have both; a thicker line means more patients.',
    limitations: [NOTE, 'At most 40 lines are drawn, the strongest first. Diagnoses with no pair among them are not shown.'],
    english: 'Which of the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}] are recorded together, and for how many patients?',
    ctes: t => `${items('dx', 'code', 'dx', 'top')(t)},\n${pairs}`,
    sql: () => `SELECT a.label AS diagnosis_a, b.label AS diagnosis_b, p.n AS patients FROM pairs p JOIN dx_named a ON a.k = p.ka JOIN dx_named b ON b.k = p.kb
WHERE p.ka < p.kb ORDER BY p.n DESC, 1, 2 LIMIT 40`,
    mapping: { chart: 'network', labels: ['diagnosis_a', 'diagnosis_b'], values: ['patients'], valueTitle: 'Patients with both' }
  }),
  own(125, 'viz-diagnosis-procedure-network', 'Diagnosis-procedure relationship', {
    family: 'network', requires: ['patient', 'diagnosis', 'procedure'],
    params: { ...filters(), diagnoses: count(6, 15, 'How many diagnoses'), procedures: count(6, 15, 'How many procedures') },
    description: 'The most common diagnoses and procedures as dots, with a line between a diagnosis and a procedure when patients have both.',
    limitations: [NOTE, 'A procedure may have nothing to do with the diagnosis it is drawn with. At most 40 lines are drawn, the strongest first.'],
    english: 'Which of the {diagnoses} most common diagnoses and the {procedures} most common procedures of {population}[, recorded as {gender}][, {age}] are recorded for the same patients?',
    ctes: t => `${items('dx', 'code', 'dx', 'diagnoses')(t)},
pr_has AS (SELECT patient_id, btrim(code) AS code, code_system, concat_ws('|', code_system, btrim(code)) AS k, max(${concept('code')}) AS name
  FROM pr WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2, 3),
pr_best AS (SELECT k, code, max(name) AS name, count(*) AS n FROM pr_has GROUP BY 1, 2 ORDER BY 4 DESC, 1 LIMIT ${t.bind(Number(t.param('procedures')))}::int),
pr_named AS (SELECT k, n, CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END AS label FROM pr_best)`,
    sql: () => `SELECT d.label AS diagnosis, p.label AS procedure, count(*)::int AS patients FROM dx_has x JOIN dx_named d ON d.k = x.k
JOIN pr_has y ON y.patient_id = x.patient_id JOIN pr_named p ON p.k = y.k GROUP BY 1, 2 ORDER BY 3 DESC, 1, 2 LIMIT 40`,
    mapping: { chart: 'network', labels: ['diagnosis', 'procedure'], values: ['patients'], valueTitle: 'Patients with both' }
  }),
  from(126, 'viz-medication-combination-network', 'Medication combination network', 'medication-pairs', { chart: 'network', labels: ['medication_a', 'medication_b'], values: ['patients'], valueTitle: 'Patients with both' }),
  own(131, 'viz-diagnosis-association', 'Diagnosis association matrix', {
    description: 'For each of the most common diagnoses (rows), the share of its patients who also have each other one (columns).',
    limitations: [NOTE, 'The matrix is not symmetric: the share of patients with A who have B differs from the share of patients with B who have A. A common diagnosis is shared by many patients simply because it is common; this is not a test of association.'],
    unit: 'percent of the patients in the row',
    english: 'Among patients of {population}[, recorded as {gender}][, {age}] with each of the {top} most common diagnoses, what share also have each of the others?',
    ctes: t => `${items('dx', 'code', 'dx', 'top')(t)},\n${pairs}`,
    sql: () => grid('round(100.0 * coalesce(p.n, 0) / nullif(a.n, 0), 1) AS percent'),
    mapping: { chart: 'heatmap', labels: ['also_has'], group: 'diagnosis_with', values: ['percent'], valueTitle: 'Percent also having it' }
  })
];
