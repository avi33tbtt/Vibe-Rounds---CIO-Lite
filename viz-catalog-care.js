'use strict';
// Visualization templates, category E (blueprint nos. 57-69; no. 70 moves to V13, which adds the patient picker).
// Encounters, procedures and immunizations. Same definition format as viz-catalog-people.js.
// The same record imported into two batches counts once.
const { filters } = require('./tpl-catalog-people');

const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const KEY = `coalesce(j->>'id', j::text)`;
const concept = field => `coalesce(j->'${field}'->'coding'->0->>'display', j->'${field}'->>'text')`;
const topParam = (n, max, label) => ({ type: 'integer', min: 1, max, default: n, label });
const FORMATS = 'YYYY';
// the most common codes of one view, as the step `best`
const best = (view, field) => t => `best AS (SELECT code_system, btrim(code) AS code, mode() WITHIN GROUP (ORDER BY ${concept(field)}) AS display, count(DISTINCT patient_id)::int AS total
  FROM ${view} WHERE code IS NOT NULL AND ${inPop} GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param('top')))}::int)`;
const joined = view => `${view} JOIN best b ON b.code = btrim(${view}.code) AND b.code_system IS NOT DISTINCT FROM ${view}.code_system`;
// the most common diagnoses of the population, as the step `member`: one row per patient and diagnosis
const diagnoses = t => `has AS (SELECT DISTINCT patient_id, btrim(code) AS code, code_system, ${concept('code')} AS name FROM dx WHERE code IS NOT NULL AND ${inPop}),
top_dx AS (SELECT code_system, code, mode() WITHIN GROUP (ORDER BY name) AS diagnosis, count(DISTINCT patient_id) AS n FROM has
  GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(Number(t.param(t.param('diagnoses') === undefined ? 'top' : 'diagnoses')))}::int),
member AS (SELECT DISTINCT h.patient_id, d.diagnosis FROM has h JOIN top_dx d ON d.code = h.code AND d.code_system IS NOT DISTINCT FROM h.code_system)`;
// one row per patient and dated encounter
const ENC = `enc AS (SELECT DISTINCT ON (patient_id, k) patient_id, coalesce(nullif(btrim(cls), ''), 'unknown') AS type, start_date::date AS start_day, end_date::date AS end_day FROM (
  SELECT patient_id, cls, start_date, end_date, ${KEY} AS k FROM en WHERE start_date IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k)`;
const dur = '(end_day - start_day)';
const q = p => `round((percentile_cont(${p}) WITHIN GROUP (ORDER BY ${dur}))::numeric, 2)`;
const BOX = ['lowest', 'p25', 'median', 'p75', 'highest'];
// counts of a whole number in up to 20 equal steps: from, to, count (the step is the step `w`)
const bins = (value, column, last) => `SELECT (floor(${value}::numeric / w.step) * w.step)::int AS from_${column}, (floor(${value}::numeric / w.step) * w.step + w.step)::int AS to_${column}, count(*)::int AS ${last}`;

const ENCOUNTERS = 'Encounters with a start date, by recorded class. An encounter without a start date is left out.';
const needsEncounters = ['patient', { domain: 'encounter', dates: true }];
const from = (number, id, title, category, template, mapping) => ({ id, number, version: 1, title, category, family: 'cartesian', source: { template }, mapping });
const own = (category, number, id, title, def) => ({ id, number, version: 1, title, category, family: 'cartesian', unit: 'patients', grain: 'group', params: filters(), ...def });
const visit = (number, id, title, def) => own('Encounters', number, id, title, { requires: needsEncounters, dates: true, limitations: [ENCOUNTERS], ...def });
const proc = (number, id, title, def) => own('Procedures', number, id, title, { requires: ['patient', 'procedure'], limitations: ['Recorded procedures at any time, by source code. Records without a code are left out. No record does not mean it was not done.'], ...def });
const shot = (number, id, title, def) => own('Immunizations', number, id, title, { requires: ['patient', { domain: 'immunization', dates: true }], dates: true, limitations: ['Recorded immunizations at any time, by source code. No record does not mean a person is not immunized. Records without a code or date are left out.'], ...def });

module.exports = [
  from(57, 'viz-encounter-types', 'Encounter type distribution', 'Encounters', 'encounters-by-type', { chart: 'donut', labels: ['encounter_type'], values: ['encounters'] }),
  from(58, 'viz-encounter-time', 'Encounter frequency over time', 'Encounters', 'encounter-trend', { chart: 'line', labels: ['period'], group: 'type', values: ['encounters'], valueTitle: 'Encounters' }),
  from(59, 'viz-encounters-per-patient', 'Encounters per patient', 'Encounters', 'encounters-per-patient', { chart: 'bar', labels: ['number_recorded'], values: ['patients'], valueTitle: 'Patients' }),
  from(60, 'viz-time-since-encounter', 'Time since last encounter', 'Encounters', 'time-since-last-encounter', { chart: 'bar', labels: ['since_last_encounter'], values: ['patients'], valueTitle: 'Patients' }),
  visit(61, 'viz-encounter-duration', 'Encounter duration distribution', {
    unit: 'encounters', description: 'Days from the start to the end of an encounter, for each encounter class: lowest, quartiles, median and longest.',
    limitations: [ENCOUNTERS, 'Only encounters with an end date. One that starts and ends on the same day is 0 days; an end before the start is left out.'],
    english: 'How long did the encounters of {population}[, recorded as {gender}][, {age}] last, by encounter class?',
    ctes: () => ENC,
    sql: () => `SELECT type AS encounter_type, min${dur} AS lowest, ${q(0.25)} AS p25, ${q(0.5)} AS median, ${q(0.75)} AS p75, max${dur} AS highest, count(*)::int AS encounters
FROM enc WHERE end_day >= start_day GROUP BY 1 ORDER BY 7 DESC, 1`,
    mapping: { chart: 'box', labels: ['encounter_type'], values: BOX, valueTitle: 'Days' }
  }),
  visit(62, 'viz-length-of-stay', 'Length of stay', {
    unit: 'encounters', description: 'How many encounters lasted each number of days from start to end, counted in up to 20 equal steps.',
    limitations: [ENCOUNTERS, 'All encounter classes together; check which one means an admission in your data. Only encounters with an end date; an end before the start is left out.'],
    english: 'How many days did the encounters of {population}[, recorded as {gender}][, {age}] last?',
    ctes: () => `${ENC},
w AS (SELECT greatest(ceil((max(end_day - start_day) + 1) / 20.0), 1)::int AS step FROM enc WHERE end_day >= start_day)`,
    sql: () => `${bins(dur, 'days', 'encounters')} FROM enc CROSS JOIN w WHERE end_day >= start_day GROUP BY 1, 2 ORDER BY 1`,
    mapping: { chart: 'histogram', values: ['from_days', 'to_days', 'encounters'], valueTitle: 'Encounters' }
  }),
  from(63, 'viz-top-procedures', 'Procedure frequency', 'Procedures', 'procedure-frequency', { chart: 'bar', labels: ['display'], values: ['patients'], horizontal: true, valueTitle: 'Patients' }),
  from(64, 'viz-procedure-time', 'Procedure trend', 'Procedures', 'procedure-trend', { chart: 'line', labels: ['period'], values: ['records'], valueTitle: 'Procedure records' }),
  proc(65, 'viz-procedure-diagnosis', 'Procedure by diagnosis', {
    params: { ...filters(), top: topParam(8, 30, 'How many procedures'), diagnoses: topParam(5, 8, 'How many diagnoses') },
    description: 'Patients with each of the most common procedures, split by the most common diagnoses of the population.',
    limitations: ['Recorded at any time, by source code. A patient with several diagnoses is counted under each, so bars can add to more than the patients with the procedure. A patient with none of those diagnoses is not shown. The diagnosis may be from another time than the procedure.'],
    requires: ['patient', 'procedure', 'diagnosis'],
    english: 'Which of the {diagnoses} most common diagnoses do patients with the {top} most common procedures of {population}[, recorded as {gender}][, {age}] have?',
    ctes: t => `${best('pr', 'code')(t)},\n${diagnoses(t)}`,
    sql: () => `SELECT b.display AS procedure, m.diagnosis, count(DISTINCT pr.patient_id)::int AS patients
FROM ${joined('pr')} JOIN member m ON m.patient_id = pr.patient_id WHERE pr.${inPop} GROUP BY b.total, b.display, m.diagnosis ORDER BY b.total DESC, 1, 2`,
    mapping: { chart: 'bar', labels: ['procedure'], group: 'diagnosis', values: ['patients'], stacked: true, horizontal: true, valueTitle: 'Patients' }
  }),
  from(66, 'viz-immunization-coverage', 'Immunization coverage', 'Immunizations', 'immunization-frequency', { chart: 'bar', labels: ['display'], values: ['percent'], horizontal: true, valueTitle: 'Percent of patients' }),
  shot(67, 'viz-immunization-time', 'Immunization frequency over time', {
    unit: 'records', params: { ...filters(), top: topParam(5, 8, 'How many vaccines') },
    description: 'The number of records of each of the most common vaccines in each year.',
    english: 'How often were the {top} most common vaccines recorded in each year for {population}[, recorded as {gender}][, {age}]?',
    ctes: best('im', 'vaccineCode'),
    sql: () => `SELECT to_char(im.occurrence_date, '${FORMATS}') AS year, b.display AS vaccine, count(DISTINCT (im.patient_id, ${KEY}))::int AS records
FROM ${joined('im')} WHERE im.occurrence_date IS NOT NULL AND im.${inPop} GROUP BY 1, b.total, b.display ORDER BY 1, b.total DESC, 2`,
    mapping: { chart: 'line', labels: ['year'], group: 'vaccine', values: ['records'], valueTitle: 'Records' }
  }),
  visit(68, 'viz-repeat-visits', 'Repeat visit distribution', {
    unit: 'visits', description: 'For each encounter that was followed by another, how long until the next one started.',
    limitations: [ENCOUNTERS, 'Any encounter class, planned or not: this is not a readmission rate. Where the end date is missing the start date is used. The last encounter of a patient has no next one and is not counted.'],
    english: 'How long after an encounter did the next one start for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `${ENC},
nxt AS (SELECT patient_id, lead(start_day) OVER (PARTITION BY patient_id ORDER BY start_day, end_day) - coalesce(end_day, start_day) AS gap FROM enc)`,
    sql: () => `SELECT CASE WHEN gap <= 0 THEN 'same day or overlapping' WHEN gap <= 7 THEN '1–7 days' WHEN gap <= 30 THEN '8–30 days' WHEN gap <= 90 THEN '31–90 days'
    WHEN gap <= 365 THEN '91–365 days' ELSE 'over 365 days' END AS days_to_next_visit, count(*)::int AS visits, count(DISTINCT patient_id)::int AS patients
FROM nxt WHERE gap IS NOT NULL GROUP BY 1 ORDER BY min(gap)`,
    mapping: { chart: 'bar', labels: ['days_to_next_visit'], values: ['visits'], valueTitle: 'Visits' }
  }),
  visit(69, 'viz-encounter-diagnosis', 'Encounter distribution by diagnosis', {
    requires: [...needsEncounters, 'diagnosis'], unit: 'encounters', params: { ...filters(), top: topParam(8, 20, 'How many diagnoses') },
    description: 'The encounters of patients with each of the most common diagnoses, split by encounter class.',
    limitations: [ENCOUNTERS, 'All encounters of a patient count under each of their diagnoses, whatever the reason for the visit, so the areas add to more than the encounters.'],
    english: 'How are the encounters of patients with the {top} most common diagnoses of {population}[, recorded as {gender}][, {age}] split by class?',
    ctes: t => `${ENC},\n${diagnoses(t)}`,
    sql: () => `SELECT m.diagnosis, e.type AS encounter_type, count(*)::int AS encounters FROM member m JOIN enc e USING (patient_id) GROUP BY 1, 2 ORDER BY 1, 2`,
    mapping: { chart: 'treemap', labels: ['diagnosis', 'encounter_type'], values: ['encounters'] }
  })
];
