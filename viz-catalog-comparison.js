'use strict';
// Visualization templates, category G (blueprint nos. 86-103). Same definition format as viz-catalog-people.js.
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
// as the step `picked`: the codes of the two diagnoses that define the groups
const picked = t => {
  const one = d => `(btrim(code) = ${t.bind(d.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(d.system || null)}::text)`;
  return `picked AS (SELECT DISTINCT btrim(code) AS code, code_system FROM dx WHERE ${one(t.param('diagnosis_a'))} OR ${one(t.param('diagnosis_b'))})`;
};
// which patients of the groups are in each named set, and the share of each group
const presence = sets => `has AS (${sets.map(([name, query], i) => `SELECT ${i} AS n, '${name}' AS trait, grp.grp, grp.patient_id, grp.patient_id IN (${query}) AS has FROM grp`).join('\n  UNION ALL ')})`;
const presenceRows = column => () => `SELECT trait AS ${column}, ${GROUP} AS cohort, count(*) FILTER (WHERE has)::int AS patients, round(100.0 * count(*) FILTER (WHERE has) / count(*), 1) AS percent
FROM has grp GROUP BY n, trait, grp.grp ORDER BY n, 2`;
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
    ctes: t => `${picked(t)},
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
  }),
  own(96, 'viz-compare-composition', 'Diagnosis composition comparison', {
    description: 'What each group’s other diagnoses are made of: the most common ones as shares of all patient–diagnosis pairs, the rest together as Other.',
    limitations: ['The two diagnoses that define the groups are left out. A patient with several diagnoses counts once in each. The shares are not prevalence.'],
    unit: 'patient–diagnosis pairs', params: { top: { type: 'integer', min: 1, max: 7, default: 6, label: 'How many diagnoses to show' } },
    english: `What share of the other diagnoses are the {top} most common ones ${WHO}?`,
    ctes: t => `${picked(t)},
${shares(t, 'dx', 'code', 'picked')},
pair AS (SELECT grp.grp, coalesce(n.label, 'Other') AS diagnosis FROM item i JOIN grp USING (patient_id)
  LEFT JOIN named n ON n.code = i.code AND n.code_system IS NOT DISTINCT FROM i.code_system
  WHERE NOT EXISTS (SELECT 1 FROM picked s WHERE s.code = i.code AND s.code_system IS NOT DISTINCT FROM i.code_system))`,
    sql: () => `SELECT ${GROUP} AS cohort, grp.diagnosis, count(*)::int AS pairs, round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY grp.grp), 1) AS percent
FROM pair grp GROUP BY grp.grp, grp.diagnosis ORDER BY 1, (grp.diagnosis = 'Other'), 3 DESC, 2`,
    mapping: { chart: 'bar', labels: ['cohort'], group: 'diagnosis', values: ['percent'], stacked: true, horizontal: true, valueTitle: 'Percent of pairs' }
  }),
  own(97, 'viz-compare-trend', 'Cohort trend comparison', {
    description: 'Encounters per patient of each group in each year.', dates: true,
    requires: ['patient', 'diagnosis', { domain: 'encounter', dates: true }], unit: 'encounters per patient',
    limitations: ['Divided by all patients of the group, whether or not they were followed in that year. The first and latest years may be partial.'],
    english: `How many encounters per patient were recorded in each year ${WHO}?`,
    ctes: t => `${sizes(t)},
enc AS (SELECT DISTINCT patient_id, coalesce(j->>'id', j::text) AS k, date_part('year', start_date)::int AS year FROM en
  WHERE start_date IS NOT NULL AND patient_id IN (SELECT patient_id FROM grp))`,
    sql: () => `SELECT y.year, ${GROUP} AS cohort, count(enc.patient_id)::int AS encounters, round(count(enc.patient_id) / s.n, 2) AS per_patient
FROM (SELECT DISTINCT year FROM enc) y CROSS JOIN size s JOIN grp ON grp.grp = s.grp
LEFT JOIN enc ON enc.patient_id = grp.patient_id AND enc.year = y.year GROUP BY y.year, grp.grp, s.n ORDER BY 1, 2`,
    mapping: { chart: 'line', labels: ['year'], group: 'cohort', values: ['per_patient'], valueTitle: 'Encounters per patient' }
  }),
  oneTest(98, 'viz-compare-trajectory', 'Cohort outcome trajectory', {
    description: 'The mean of one test in each year after the first dated record of the group’s diagnosis.', dates: true,
    requires: ['patient', { domain: 'diagnosis', dates: true }, { domain: 'observation', dates: true }],
    limitations: ['Each patient counts once per year (their own mean). Who is tested differs between years, so a change in the line need not be a change in any patient. This does not show the effect of treatment.'],
    english: `How does the mean {measure} in {unit} change in the years after diagnosis ${WHO}?`,
    ctes: t => {
      const m = t.param('measure'), a = t.param('diagnosis_a'), b = t.param('diagnosis_b');
      const first = d => `code_of.code = ${t.bind(d.code)}::text AND code_of.code_system IS NOT DISTINCT FROM ${t.bind(d.system || null)}::text`;
      return `${groups(t)},
start AS (SELECT grp.patient_id, grp.grp, min(code_of.onset_date::date) AS day0
  FROM grp JOIN (SELECT patient_id, btrim(code) AS code, code_system, onset_date FROM dx) code_of ON code_of.patient_id = grp.patient_id
  WHERE (grp.grp = 'A only' AND ${first(a)}) OR (grp.grp = 'B only' AND ${first(b)}) GROUP BY 1, 2),
res AS (SELECT DISTINCT patient_id, effective_date, value FROM ob
  WHERE btrim(code) = ${t.bind(m.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(m.system === undefined ? null : m.system)}::text
    AND btrim(unit) = ${t.bind(t.param('unit'))}::text AND value IS NOT NULL AND effective_date IS NOT NULL AND patient_id IN (SELECT patient_id FROM grp)),
per AS (SELECT s.grp, s.patient_id, (res.effective_date::date - s.day0) / 365 AS year, avg(res.value) AS value
  FROM res JOIN start s ON s.patient_id = res.patient_id WHERE res.effective_date::date >= s.day0 GROUP BY 1, 2, 3)`;
    },
    sql: () => `SELECT year AS years_since_diagnosis, ${GROUP} AS cohort, round(avg(value), 2) AS mean, count(*)::int AS patients
FROM per grp GROUP BY year, grp.grp ORDER BY 1, 2`,
    mapping: { chart: 'line', labels: ['years_since_diagnosis'], group: 'cohort', values: ['mean'], valueTitle: 'Mean result' }
  }),
  own(99, 'viz-compare-profile', 'Cohort demographic profile comparison', {
    description: 'The share of each group that is female, male and in three age ranges, on one radar.',
    limitations: ['Age is at the latest clinical date in the data. A missing gender or birth date counts as not in that share.'],
    requires: ['diagnosis', { domain: 'patient', dates: true }],
    english: `How do the demographic profiles compare ${WHO}?`,
    ctes: t => `${groups(t)},
who AS (SELECT grp.grp, lower(pop.gender) AS gender, pop.age FROM grp JOIN pop ON pop.patient_id = grp.patient_id)`,
    sql: () => `SELECT v.trait, ${GROUP} AS cohort, round(100.0 * count(*) FILTER (WHERE v.has) / count(*), 1) AS percent
FROM who grp CROSS JOIN LATERAL (VALUES (1, 'Female', grp.gender = 'female'), (2, 'Male', grp.gender = 'male'), (3, 'Under 40', grp.age < 40),
  (4, 'Aged 40–64', grp.age BETWEEN 40 AND 64), (5, '65 and over', grp.age >= 65)) v(n, trait, has)
GROUP BY v.n, v.trait, grp.grp ORDER BY v.n, 2`,
    mapping: { chart: 'radar', labels: ['trait'], group: 'cohort', values: ['percent'], valueTitle: 'Percent of the group' }
  }),
  own(100, 'viz-compare-completeness', 'Cohort data completeness comparison', {
    description: 'The share of each group that has each kind of information recorded.',
    limitations: ['A patient without a record of a kind may never have had one: this is presence, not quality.'],
    requires: ['patient', 'diagnosis'],
    english: `How complete is the data ${WHO}?`,
    ctes: t => `${groups(t)},
${presence([['Gender', "SELECT patient_id FROM pop WHERE lower(gender) NOT IN ('', 'unknown')"], ['Birth date', 'SELECT patient_id FROM pop WHERE birth_date IS NOT NULL'],
  ['Encounter', 'SELECT patient_id FROM en'], ['Test result', 'SELECT patient_id FROM ob'], ['Medication', 'SELECT patient_id FROM rx'], ['Procedure', 'SELECT patient_id FROM pr']])}`,
    sql: presenceRows('field'),
    mapping: { chart: 'heatmap', labels: ['field'], group: 'cohort', values: ['percent'], valueTitle: 'Percent' }
  }),
  own(101, 'viz-compare-matrix', 'Cohort characteristic matrix', {
    description: 'A grid of characteristics against the two groups: the share of each group with each one.',
    limitations: ['Records at any time. Age is at the latest clinical date in the data.'],
    requires: ['diagnosis', { domain: 'patient', dates: true }],
    english: `Which characteristics do the patients have ${WHO}?`,
    ctes: t => `${groups(t)},
${presence([['Female', "SELECT patient_id FROM pop WHERE lower(gender) = 'female'"], ['Aged 65 and over', 'SELECT patient_id FROM pop WHERE age >= 65'],
  ['Emergency visit', "SELECT patient_id FROM en WHERE upper(btrim(cls)) = 'EMER'"], ['Inpatient stay', "SELECT patient_id FROM en WHERE upper(btrim(cls)) IN ('IMP', 'ACUTE')"],
  ['Any medication', 'SELECT patient_id FROM rx'], ['Any procedure', 'SELECT patient_id FROM pr']])}`,
    sql: presenceRows('characteristic'),
    mapping: { chart: 'heatmap', labels: ['characteristic'], group: 'cohort', values: ['percent'], valueTitle: 'Percent' }
  }),
  own(102, 'viz-compare-overlap', 'Cohort overlap', {
    description: 'Patients with diagnosis A only, with both, and with diagnosis B only, as two overlapping circles.',
    limitations: ['This chart also counts the patients with both. The circles are not drawn to scale.'],
    english: 'How much do patients with {diagnosis_a} and patients with {diagnosis_b} overlap among {population}[, recorded as {gender}][, {age}]?',
    ctes: groups,
    sql: () => `SELECT count(*) FILTER (WHERE patient_id NOT IN (SELECT patient_id FROM gb))::int AS a_only,
  count(*) FILTER (WHERE patient_id IN (SELECT patient_id FROM gb))::int AS both_diagnoses,
  (SELECT count(*) FROM gb WHERE patient_id NOT IN (SELECT patient_id FROM ga))::int AS b_only FROM ga`,
    mapping: { chart: 'venn', values: ['a_only', 'both_diagnoses', 'b_only'] }
  }),
  own(103, 'viz-compare-dimensions', 'Cohort distribution across multiple dimensions', {
    description: 'Parallel coordinates: one line per group across mean age, encounters, diagnoses and medications per patient.',
    limitations: ['Each axis has its own scale, from zero to the larger group’s value: compare the two lines on one axis, not one axis with another. Means hide the spread.'],
    requires: ['diagnosis', { domain: 'patient', dates: true }], unit: 'mean per patient',
    english: `How do the groups compare across several measures ${WHO}?`,
    ctes: t => `${groups(t)},
per AS (SELECT grp.grp, pop.age::numeric AS age,
  (SELECT count(DISTINCT coalesce(j->>'id', j::text)) FROM en WHERE en.patient_id = grp.patient_id) AS encounters,
  (SELECT count(DISTINCT btrim(code)) FROM dx WHERE dx.patient_id = grp.patient_id) AS diagnoses,
  (SELECT count(DISTINCT btrim(code)) FROM rx WHERE rx.patient_id = grp.patient_id) AS medications
  FROM grp JOIN pop ON pop.patient_id = grp.patient_id)`,
    sql: () => `SELECT v.measure, ${GROUP} AS cohort, round(avg(v.x), 2) AS mean
FROM per grp CROSS JOIN LATERAL (VALUES (1, 'Age (years)', grp.age), (2, 'Encounters', grp.encounters::numeric),
  (3, 'Different diagnoses', grp.diagnoses::numeric), (4, 'Different medications', grp.medications::numeric)) v(n, measure, x)
GROUP BY v.n, v.measure, grp.grp ORDER BY v.n, 2`,
    mapping: { chart: 'parallel', labels: ['measure'], group: 'cohort', values: ['mean'] }
  })
];
