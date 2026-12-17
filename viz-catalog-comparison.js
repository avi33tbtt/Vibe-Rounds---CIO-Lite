'use strict';
// Visualization templates, category G part 1 (blueprint nos. 86-95). Same definition format as viz-catalog-people.js.
// The two cohorts are those of the comparison analytics templates: patients with diagnosis A only and with diagnosis B only.
// Saved cohorts are not compared, because one cohort is always active and limits every read.
const { filters, groups, differ, twoGroups, GROUPS } = require('./tpl-catalog-comparison').shared;
const abnormal = require('./tpl-catalog-ranges').find(d => d.id === 'abnormal-results');

const CATEGORY = 'Cohort comparison';
const NOTE = 'Group A has diagnosis A only and group B diagnosis B only; patients with both are left out. The groups are not matched or adjusted: a difference does not show a cause.';
const WHO = 'for group A (with {diagnosis_a} only) and group B (with {diagnosis_b} only) among {population}[, recorded as {gender}][, {age}]';
const GROUP = `CASE grp.grp WHEN 'A only' THEN 'Group A' ELSE 'Group B' END`;
// the step size: patients in each group
const sizes = t => `${groups(t)},\nsize AS (SELECT grp, count(*)::numeric AS n FROM grp GROUP BY 1)`;
const topParam = label => ({ type: 'integer', min: 1, max: 20, default: 10, label });

const own = (number, id, title, def) => ({ id, number, version: 1, title, category: CATEGORY, family: 'cartesian', unit: 'patients', grain: 'group',
  requires: ['patient', 'diagnosis'], check: differ, ...def, limitations: [NOTE, ...(def.limitations || [])],
  params: { ...filters(), ...twoGroups, ...def.params }, example: { ...GROUPS, ...def.example } });

// one test in one unit
const oneTest = (number, id, title, def) => own(number, id, title, { requires: ['patient', 'diagnosis', 'observation'], ...def,
  params: { measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
    unit: { type: 'value', required: true, source: 'observation-units', for: 'measure', label: 'Unit' } },
  example: { measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' }, unit: '%' } });
// as the step `res`: one row per patient and numeric result, a record imported twice counting once
const results = t => {
  const m = t.param('measure');
  return `${groups(t)},
res AS (SELECT DISTINCT ON (patient_id, k) patient_id, value FROM (
  SELECT patient_id, value, coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit)) AS k FROM ob
  WHERE btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text
    AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL AND patient_id IN (SELECT patient_id FROM pop)) s ORDER BY patient_id, k)`;
};

// The share of each group that has each of the most common coded items of one view. skip: codes left out.
const shares = (t, view, concept, skip) => {
  const name = `coalesce(j->'${concept}'->'coding'->0->>'display', j->'${concept}'->>'text')`;
  return `${sizes(t)},
item AS (SELECT patient_id, code_system, btrim(code) AS code, max(${name}) AS name FROM ${view}
  WHERE code IS NOT NULL AND patient_id IN (SELECT patient_id FROM grp) GROUP BY 1, 2, 3),
best AS (SELECT code_system, code, coalesce(max(name), code) AS name, count(*) AS total FROM item${skip ? `
  WHERE NOT EXISTS (SELECT 1 FROM ${skip} s WHERE s.code = item.code AND s.code_system IS NOT DISTINCT FROM item.code_system)` : ''}
  GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int),
named AS (SELECT code_system, code, total, CASE WHEN count(*) OVER (PARTITION BY name) > 1 THEN name || ' (' || code || ')' ELSE name END AS label FROM best)`;
};
// every item has a row for each group, so none recorded is 0 and not blank
const shareRows = column => () => `SELECT b.label AS ${column}, ${GROUP} AS cohort,
  count(i.patient_id)::int AS patients, round(100.0 * count(i.patient_id) / s.n, 1) AS percent
FROM named b CROSS JOIN size s JOIN grp ON grp.grp = s.grp
LEFT JOIN item i ON i.patient_id = grp.patient_id AND i.code = b.code AND i.code_system IS NOT DISTINCT FROM b.code_system
GROUP BY b.total, b.label, grp.grp, s.n ORDER BY b.total DESC, 1, 2`;
const shareChart = column => ({ chart: 'bar', labels: [column], group: 'cohort', values: ['percent'], horizontal: true, valueTitle: 'Percent of the group' });

module.exports = [
  own(86, 'viz-compare-size', 'Cohort size comparison', {
    description: 'The number of patients in each group.',
    english: `How many patients are there ${WHO}?`,
    ctes: groups,
    sql: () => `SELECT count(*) FILTER (WHERE grp = 'A only')::int AS group_a, count(*) FILTER (WHERE grp = 'B only')::int AS group_b FROM grp`,
    mapping: { chart: 'kpi', values: ['group_a', 'group_b'] }
  }),
  own(87, 'viz-compare-gender', 'Demographic comparison', {
    description: 'The share of each group with each recorded gender.',
    english: `How do the recorded genders compare ${WHO}?`,
    ctes: sizes,
    sql: () => `SELECT coalesce(pop.gender, 'unknown') AS gender, ${GROUP} AS cohort, count(*)::int AS patients, round(100.0 * count(*) / size.n, 1) AS percent
FROM grp JOIN pop ON pop.patient_id = grp.patient_id JOIN size ON size.grp = grp.grp GROUP BY 1, grp.grp, size.n ORDER BY 1, 2`,
    mapping: { chart: 'bar', labels: ['gender'], group: 'cohort', values: ['percent'], valueTitle: 'Percent of the group' }
  }),
  own(88, 'viz-compare-age', 'Age distribution comparison', {
    description: 'The ages of the two groups in 10-year steps, drawn over each other.',
    limitations: ['Age is at the latest clinical date in the data. Patients with no birth date are left out; each percentage is of the group’s patients with an age.'],
    requires: ['diagnosis', { domain: 'patient', dates: true }],
    english: `How do the ages compare ${WHO}?`,
    ctes: t => `${groups(t)},
aged AS (SELECT grp.grp, pop.age / 10 * 10 AS low, count(*) AS n FROM grp JOIN pop ON pop.patient_id = grp.patient_id WHERE pop.age IS NOT NULL GROUP BY 1, 2)`,
    sql: () => `SELECT b.low::text || '–' || (b.low + 9)::text AS age_band, ${GROUP} AS cohort, coalesce(a.n, 0)::int AS patients,
  round(100.0 * coalesce(a.n, 0) / sum(coalesce(a.n, 0)) OVER (PARTITION BY grp.grp), 1) AS percent
FROM (SELECT DISTINCT low FROM aged) b CROSS JOIN (SELECT DISTINCT grp FROM aged) grp
LEFT JOIN aged a ON a.low = b.low AND a.grp = grp.grp ORDER BY b.low, 2`,
    mapping: { chart: 'overlay', labels: ['age_band'], group: 'cohort', values: ['percent'], valueTitle: 'Percent of the group' }
  }),
  own(89, 'viz-compare-diagnoses', 'Diagnosis prevalence comparison', {
    description: 'The other diagnoses recorded for the most patients of the two groups, with the share of each group.',
    limitations: ['The two diagnoses that define the groups are not listed. Related codes are counted separately.'],
    params: { top: topParam('How many diagnoses to show') },
    english: `How common are the {top} most frequent other diagnoses ${WHO}?`,
    ctes: t => `picked AS (SELECT DISTINCT btrim(code) AS code, code_system FROM dx WHERE (btrim(code) = ${t.bind(t.param('diagnosis_a').code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(t.param('diagnosis_a').system || null)}::text)
  OR (btrim(code) = ${t.bind(t.param('diagnosis_b').code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(t.param('diagnosis_b').system || null)}::text)),
${shares(t, 'dx', 'code', 'picked')}`,
    sql: shareRows('diagnosis'), mapping: shareChart('diagnosis')
  }),
  oneTest(90, 'viz-compare-test-mean', 'Laboratory mean comparison', {
    description: 'The mean result of one test in each group, as one dot per group.',
    limitations: ['Every result counts once, so patients tested often weigh more. Units are never converted.'],
    english: `How do the mean {measure} results in {unit} compare ${WHO}?`,
    ctes: results,
    sql: () => `SELECT ${GROUP} AS cohort, round(avg(res.value), 2) AS mean, count(DISTINCT res.patient_id)::int AS patients, count(*)::int AS results
FROM res JOIN grp USING (patient_id) GROUP BY grp.grp ORDER BY 1`,
    mapping: { chart: 'dot', labels: ['cohort'], values: ['mean'], valueTitle: 'Mean result' }
  }),
  oneTest(91, 'viz-compare-test-spread', 'Laboratory distribution comparison', {
    description: 'One box per group for the results of one test: median and middle half, with whiskers to the lowest and highest.',
    limitations: ['Every result counts once, so patients tested often weigh more. Units are never converted.'],
    english: `How are {measure} results in {unit} spread ${WHO}?`,
    ctes: results,
    sql: () => `SELECT ${GROUP} AS cohort, min(res.value) AS lowest,
  round((percentile_cont(0.25) WITHIN GROUP (ORDER BY res.value))::numeric, 2) AS q1,
  round((percentile_cont(0.5) WITHIN GROUP (ORDER BY res.value))::numeric, 2) AS median,
  round((percentile_cont(0.75) WITHIN GROUP (ORDER BY res.value))::numeric, 2) AS q3,
  max(res.value) AS highest, count(DISTINCT res.patient_id)::int AS patients
FROM res JOIN grp USING (patient_id) GROUP BY grp.grp ORDER BY 1`,
    mapping: { chart: 'box', labels: ['cohort'], values: ['lowest', 'q1', 'median', 'q3', 'highest'], valueTitle: 'Result' }
  }),
  own(92, 'viz-compare-abnormal', 'Abnormal test proportion comparison', {
    description: 'For one test, the share of each group’s results that are high, low, abnormal, normal or not judged.',
    limitations: abnormal.limitations, requires: ['patient', 'diagnosis', 'observation'], dates: true, unit: 'results',
    params: { measure: abnormal.params.measure, unit: abnormal.params.unit },
    example: { measure: abnormal.example.measure, unit: abnormal.example.unit },
    english: `What share of {measure} results in {unit} are high, low or normal ${WHO}?`,
    ctes: t => `${groups(t)},\n${abnormal.ctes(t)}`,
    sql: () => `SELECT ${GROUP} AS cohort, judged.result_flag, count(*)::int AS results,
  round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY grp.grp), 1) AS percent
FROM judged JOIN grp ON grp.patient_id = judged.patient_id GROUP BY grp.grp, judged.result_flag ORDER BY 1, 2`,
    mapping: { chart: 'bar', labels: ['cohort'], group: 'result_flag', values: ['percent'], stacked: true, horizontal: true, valueTitle: 'Percent of results' }
  }),
  own(93, 'viz-compare-medications', 'Medication utilization comparison', {
    description: 'The medications recorded for the most patients of the two groups, with the share of each group.',
    limitations: ['Medication records at any time, by source code. They are not proof that a medicine was taken.'],
    requires: ['patient', 'diagnosis', 'medication'], params: { top: topParam('How many medications to show') },
    english: `How common are the {top} most frequent medications ${WHO}?`,
    ctes: t => shares(t, 'rx', 'medicationCodeableConcept'),
    sql: shareRows('medication'), mapping: shareChart('medication')
  }),
  own(94, 'viz-compare-encounters', 'Encounter utilization comparison', {
    description: 'The mean number of encounters per patient of each type, in each group.',
    limitations: ['All patients of a group are in the mean, also those with no encounter. Encounters may simply not have been imported.'],
    requires: ['patient', 'diagnosis', 'encounter'], unit: 'encounters per patient',
    english: `How many encounters of each type are recorded per patient ${WHO}?`,
    ctes: t => `${sizes(t)},
enc AS (SELECT DISTINCT patient_id, coalesce(j->>'id', j::text) AS k, coalesce(nullif(btrim(cls), ''), 'unknown') AS type FROM en WHERE patient_id IN (SELECT patient_id FROM grp))`,
    sql: () => `SELECT k.type AS encounter_type, ${GROUP} AS cohort, count(enc.patient_id)::int AS encounters, round(count(enc.patient_id) / s.n, 2) AS per_patient
FROM (SELECT DISTINCT type FROM enc) k CROSS JOIN size s JOIN grp ON grp.grp = s.grp
LEFT JOIN enc ON enc.patient_id = grp.patient_id AND enc.type = k.type GROUP BY k.type, grp.grp, s.n ORDER BY 1, 2`,
    mapping: { chart: 'bar', labels: ['encounter_type'], group: 'cohort', values: ['per_patient'], valueTitle: 'Encounters per patient' }
  }),
  own(95, 'viz-compare-procedures', 'Procedure utilization comparison', {
    description: 'The procedures recorded for the most patients of the two groups, with the share of each group.',
    limitations: ['Procedure records at any time, by source code.'],
    requires: ['patient', 'diagnosis', 'procedure'], params: { top: topParam('How many procedures to show') },
    english: `How common are the {top} most frequent procedures ${WHO}?`,
    ctes: t => shares(t, 'pr', 'code'),
    sql: shareRows('procedure_name'), mapping: shareChart('procedure_name')
  })
];
