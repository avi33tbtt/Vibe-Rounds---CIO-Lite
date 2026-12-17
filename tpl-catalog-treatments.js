'use strict';
// Analytics templates about medications, procedures and immunizations (blueprint §11, nos. 15, 16 and 19): how often each
// code is recorded. Same definition format as the others. Views rx, pr, im; no dates are read (V2). The same record
// imported into two batches of a group appears twice there, so one row is kept per patient and record: the record id, or
// without one the whole record, so that two different records never count as one.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});

const frequency = ({ id, title, category, domain, view, concept, plural, limitations }) => ({
  id, version: 1, title, category, limitations,
  description: `The ${plural} recorded for the most patients: code system, code, name, number of patients, number of records and the share of the population.`,
  unit: 'patients', denominator: `Percentages are of all the patients in the population, with or without the ${domain}.`, grain: 'group',
  requires: ['patient', domain],
  params: { ...filters(), top: { type: 'integer', min: 1, max: 200, default: 20, label: `How many ${plural} to show` } },
  english: `What are the {top} most common ${plural} recorded for {population}[, recorded as {gender}][, {age}]?`,
  notes: ['Records without a code are left out. The same record imported twice is counted once.'],
  ctes: () => `rec AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, j FROM (
  SELECT patient_id, btrim(code) AS code, code_system, j, coalesce(j->>'id', j::text) AS k FROM ${view}
  WHERE code IS NOT NULL AND patient_id IN (SELECT patient_id FROM pop)) s ORDER BY patient_id, k)`,
  sql: t => `SELECT code_system AS system, code, mode() WITHIN GROUP (ORDER BY coalesce(j->'${concept}'->'coding'->0->>'display', j->'${concept}'->>'text')) AS display,
  count(DISTINCT patient_id)::int AS patients, count(*)::int AS records,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1) AS percent
FROM rec GROUP BY 1, 2 ORDER BY 4 DESC, 2, 1 LIMIT ${t.bind(t.param('top'))}::int`
});

module.exports = [
  frequency({ id: 'medication-frequency', title: 'Most common medications', category: 'Medications', domain: 'medication', view: 'rx', concept: 'medicationCodeableConcept', plural: 'medications',
    limitations: ['These are medication records, such as prescriptions: they do not show that a medicine was taken or is still being taken. A code taken from a separate medication record has no code system.'] }),
  frequency({ id: 'procedure-frequency', title: 'Most common procedures', category: 'Procedures', domain: 'procedure', view: 'pr', concept: 'code', plural: 'procedures',
    limitations: ['Recorded procedures at any time. No record does not mean the procedure was never done.'] }),
  frequency({ id: 'immunization-frequency', title: 'Most common immunizations', category: 'Immunizations', domain: 'immunization', view: 'im', concept: 'vaccineCode', plural: 'immunizations',
    limitations: ['Recorded immunizations at any time; no record does not mean a person is not immunized. The latest date in the data, used for age, ignores immunization dates.'] })
];
