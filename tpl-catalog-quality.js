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
  },
  {
    id: 'repeated-records', version: 1, title: 'Records repeated under different ids', category: 'Data quality',
    description: 'For each data type: the number of records, and how many have exactly the same content as another record of the same patient but a different record id.',
    limitations: ['The same record imported into two batches of a group counts once, so this finds repeats inside the data itself, not repeated imports.', 'Content means everything in the record except its id. Two real events with identical content (for example two doses on the same day) are also listed, so a repeat is a hint, not proof. Records without an id cannot be compared this way.'],
    unit: 'records', denominator: 'Percentages are of the records of that data type.', grain: 'group',
    requires: ['patient'],
    params: filters(),
    english: 'Which records of {population}[, recorded as {gender}][, {age}] repeat the content of another record under a different id?',
    ctes: () => `rec AS (${[['encounter', 'en'], ['diagnosis', 'dx'], ['observation', 'ob'], ['medication', 'rx'], ['procedure', 'pr'], ['immunization', 'im'], ['allergy', 'al']].map(([name, view]) =>
      `SELECT '${name}' AS resource, patient_id, coalesce(j->>'id', j::text) AS k, (j::jsonb - 'id')::text AS c FROM ${view} WHERE ${inPop}`).join('\n  UNION ALL ')}),
u AS (SELECT DISTINCT ON (resource, patient_id, k) resource, patient_id, c FROM rec ORDER BY resource, patient_id, k)`,
    sql: () => `SELECT resource, count(*)::int AS records, (count(*) - count(DISTINCT (patient_id, c)))::int AS repeated_content,
  round(100.0 * (count(*) - count(DISTINCT (patient_id, c))) / count(*), 1) AS percent
FROM u GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'impossible-values', version: 1, title: 'Impossible dates and values', category: 'Data quality',
    description: 'Counts of records that cannot be right: dates in the future or before 1900, encounters that end before they start, patients over 120 years old and negative numeric results.',
    limitations: ['Each line is a plausibility check, not proof of an error. A negative result can be valid for some tests. Dates are compared with today, not with the data.', 'Only checks the app can make from the stored fields are listed; a line with 0 means none found. Records whose patient is missing are not visible here.'],
    unit: 'records', grain: 'group', requires: ['patient'], dates: true, insurance: true,
    params: filters(),
    english: 'Which records of {population}[, recorded as {gender}][, {age}] have impossible dates or values?',
    ctes: () => `${records()},
dated AS (${RESOURCES.filter(r => r[2]).map(([name, view, date]) => `SELECT '${name}' AS resource, patient_id, ${date}::date AS day FROM ${from(view)}`).join('\n  UNION ALL ')})`,
    sql: () => `SELECT check_name AS "check", records, patients FROM (
  SELECT resource || ': date after today' AS check_name, count(*) FILTER (WHERE day > current_date)::int AS records, count(DISTINCT patient_id) FILTER (WHERE day > current_date)::int AS patients FROM dated GROUP BY resource
  UNION ALL SELECT resource || ': date before 1900', count(*) FILTER (WHERE day < DATE '1900-01-01')::int, count(DISTINCT patient_id) FILTER (WHERE day < DATE '1900-01-01')::int FROM dated GROUP BY resource
  UNION ALL SELECT 'encounter: ends before it starts', count(*)::int, count(DISTINCT patient_id)::int FROM r_en WHERE end_date < start_date
  UNION ALL SELECT 'patient: older than 120 years', count(*)::int, count(*)::int FROM pop WHERE age > 120
  UNION ALL SELECT 'observation: negative numeric result', count(*)::int, count(DISTINCT patient_id)::int FROM r_ob WHERE value < 0) s ORDER BY 1`
  },
  {
    id: 'mixed-units', version: 1, title: 'Tests recorded in more than one unit', category: 'Data quality',
    description: 'The tests whose numeric results are recorded in more than one unit (or with and without a unit), with the results and patients for each unit.',
    limitations: ['Units are compared as written, so \"mg/dl\" and \"mg/dL\" are listed as two units. Units are never converted. Results without a number are left out.'],
    unit: 'results', denominator: 'Percentages are of the numeric results of that test.', grain: 'group', requires: ['patient', 'observation'],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many tests to show' } },
    english: 'Which tests are recorded in more than one unit for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, code, code_system, unit, name FROM (
  SELECT patient_id, btrim(code) AS code, code_system, coalesce(nullif(btrim(unit), ''), 'no unit') AS unit, coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text') AS name,
    coalesce(j->>'id', concat_ws('|', code_system, code, value::text, unit)) AS k
  FROM ob WHERE code IS NOT NULL AND value IS NOT NULL AND ${inPop}) s ORDER BY patient_id, k),
per AS (SELECT code_system, code, unit, max(name) AS name, count(*)::int AS results, count(DISTINCT patient_id)::int AS patients FROM obs GROUP BY 1, 2, 3),
tot AS (SELECT *, count(*) OVER (PARTITION BY code_system, code)::int AS units, sum(results) OVER (PARTITION BY code_system, code)::int AS total FROM per),
mixed AS (SELECT *, dense_rank() OVER (ORDER BY total DESC, code_system, code) AS rank FROM tot)`,
    sql: t => `SELECT code_system AS system, code, name AS test, unit, results, patients, units AS units_for_test, round(100.0 * results / total, 1) AS percent
FROM mixed WHERE units > 1 AND rank <= ${t.bind(t.param('top'))}::int ORDER BY rank, results DESC, unit`
  }
];
