'use strict';
// Analytics templates about the data itself (blueprint §11, nos. 23 and 24): missing values by field, and date coverage
// with resource counts. Dates are read, so V4; cv and cl are read, so source data only (no enrichment).
// A record imported into two batches of a group counts once (record id, or without one the whole record).
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';

// resource name, view, its date column, and the fields checked (label, column, true when it is text)
const RESOURCES = [
  ['patient', 'pop', 'birth_date', [['gender', 'gender', true], ['birth date', 'birth_date']]],
  ['encounter', 'en', 'start_date', [['type', 'cls', true], ['start date', 'start_date'], ['end date', 'end_date']]],
  ['diagnosis', 'dx', 'onset_date', [['code', 'code', true], ['code system', 'code_system', true], ['onset date', 'onset_date']]],
  ['observation', 'ob', 'effective_date', [['code', 'code', true], ['code system', 'code_system', true], ['numeric value', 'value'], ['unit', 'unit', true], ['result date', 'effective_date']]],
  ['medication', 'rx', 'prescribed_date', [['code', 'code', true], ['code system', 'code_system', true], ['prescribed date', 'prescribed_date']]],
  ['procedure', 'pr', 'performed_date', [['code', 'code', true], ['code system', 'code_system', true], ['performed date', 'performed_date']]],
  ['immunization', 'im', 'occurrence_date', [['code', 'code', true], ['code system', 'code_system', true], ['vaccination date', 'occurrence_date']]],
  ['allergy', 'al', null, [['substance', 'substance', true], ['severity', 'severity', true], ['reaction', 'reaction', true]]],
  ['coverage', 'cv', 'period_start', [['payer type', 'payer_type_code', true], ['start date', 'period_start']]],
  ['claim', 'cl', 'service_start', [['type', 'claim_type', true], ['service date', 'service_start'], ['billed amount', 'billed_amount'], ['paid amount', 'paid_amount']]]
];

// one CTE per resource, r_<view>, with one row per record
const unique = ([, view]) => {
  if (view === 'pop') return null;
  if (view === 'cv') return `r_cv AS (SELECT DISTINCT patient_id, payer_type_code, period_start, period_end FROM cv WHERE ${inPop})`;
  const key = view === 'cl' ? 'claim_id' : `coalesce(j->>'id', j::text)`;
  return `r_${view} AS (SELECT DISTINCT ON (patient_id, ${key}) * FROM ${view} WHERE ${inPop} ORDER BY patient_id, ${key})`;
};
const from = view => view === 'pop' ? 'pop' : `r_${view}`;
const records = () => RESOURCES.map(unique).filter(Boolean).join(',\n');

module.exports = [
  {
    id: 'missing-fields', version: 1, title: 'Missing values by field', category: 'Data quality',
    description: 'For each supported field: how many records have a value and how many do not, and the number of patients with such records.',
    limitations: ['Missing means the imported field is empty: it does not say the event did not happen.', 'A result recorded as text or a category has no numeric value and counts as missing that field.', 'Only fields the app stores are checked, and data types with no record are not listed. Codes are as imported, without enrichment.'],
    unit: 'records', denominator: 'Percentages are of the records of that data type, for that field.', grain: 'group',
    requires: ['patient'], dates: true, insurance: true,
    params: filters(),
    english: 'Which fields are missing in the records of {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `${records()},
fields AS (${RESOURCES.flatMap(([name, view, , list]) => list.map(([label, col, isText]) =>
      `SELECT '${name}' AS resource, '${label}' AS field, patient_id, ${isText ? `nullif(btrim(${col}), '')` : col} IS NULL AS missing FROM ${from(view)}`)).join('\n  UNION ALL ')})`,
    sql: () => `SELECT resource, field, CASE WHEN missing THEN 'missing' ELSE 'present' END AS status, count(*)::int AS records, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(*) / sum(count(*)) OVER (PARTITION BY resource, field), 1) AS percent
FROM fields GROUP BY resource, field, missing ORDER BY 1, 2, 3`
  },
  {
    id: 'date-coverage', version: 1, title: 'Date coverage and record counts', category: 'Data quality',
    description: 'For each data type: the number of records and patients, how many records are dated, and the earliest and latest date.',
    limitations: ['The date is the birth date for patients, the start date for encounters and coverage, the onset, result, prescribed, performed, vaccination or service date for the others. Allergies have none.', 'Data types with no record are not listed. Unlikely dates are shown as recorded.'],
    unit: 'records', denominator: 'Counts are of records; patients are those with at least one.', grain: 'group',
    requires: ['patient'], dates: true, insurance: true,
    params: filters(),
    english: 'How many records of each type, over which dates, are there for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `${records()},
dated AS (${RESOURCES.map(([name, view, date]) => `SELECT '${name}' AS resource, patient_id, ${date ? date + '::date' : 'NULL::date'} AS day FROM ${from(view)}`).join('\n  UNION ALL ')})`,
    sql: () => `SELECT resource, count(*)::int AS records, count(DISTINCT patient_id)::int AS patients, count(day)::int AS dated_records,
  (count(*) - count(day))::int AS undated_records, to_char(min(day), 'YYYY-MM-DD') AS earliest, to_char(max(day), 'YYYY-MM-DD') AS latest
FROM dated GROUP BY resource ORDER BY 1`
  }
];
