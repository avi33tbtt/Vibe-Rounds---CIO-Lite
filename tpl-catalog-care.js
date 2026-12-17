'use strict';
// Analytics templates about encounters and allergies (blueprint §11, nos. 17, 18 and 20). Same definition format as the
// others. Views en and al. One row is kept per patient and record (the record id, or without one the whole record), so a
// record imported into two batches of a group counts once. Dates are read only when the template or the choice needs
// them, so that the other runs stay in V2.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const KEY = `coalesce(j->>'id', j::text) AS k`;
const share = 'round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1)';
const SHARE_NOTE = 'Percentages are of all the patients in the population, with or without such a record.';

// a chosen period as a condition on the encounter start date (relative periods end on the as-of date)
const during = t => {
  const p = t.param('period');
  if (!p) return '';
  if (p.kind === 'absolute') return ` AND start_date::date BETWEEN ${t.bind(p.from)}::date AND ${t.bind(p.to)}::date`;
  return ` AND start_date::date > ((SELECT d FROM ref) - ${t.bind(`${p.value} ${p.unit}`)}::interval)::date AND start_date::date <= (SELECT d FROM ref)`;
};

module.exports = [
  {
    id: 'encounters-by-type', version: 1, title: 'Encounters by type', category: 'Encounters',
    description: 'For each recorded encounter type: the number of patients, the number of encounters and the share of the population, at any time or in a period.',
    limitations: ['The type is the encounter class as recorded. A patient with several types is counted under each, so the shares can add to more than 100.', 'With a period, encounters are placed by their start date and those without one are left out.'],
    unit: 'patients', denominator: SHARE_NOTE, grain: 'group', requires: ['patient', 'encounter'],
    params: { ...filters(), period: { type: 'period', label: 'Period' } },
    english: 'How many patients and encounters of each type are recorded for {population}[, recorded as {gender}][, {age}][, {period}]?',
    ctes: t => `enc AS (SELECT DISTINCT ON (patient_id, k) patient_id, cls FROM (
  SELECT patient_id, btrim(cls) AS cls, ${KEY} FROM en WHERE ${inPop}${during(t)}) s ORDER BY patient_id, k)`,
    sql: () => `SELECT coalesce(nullif(cls, ''), 'unknown') AS encounter_type, count(DISTINCT patient_id)::int AS patients, count(*)::int AS encounters, ${share} AS percent
FROM enc GROUP BY 1 ORDER BY 3 DESC, 1`
  },
  {
    id: 'time-since-last-encounter', version: 1, title: 'Time since last encounter', category: 'Encounters',
    description: 'How long before the latest date in the data each patient had their last encounter, in ranges of days.',
    limitations: ['Counted from the latest clinical date in the data, not from today.', 'Patients with no dated encounter are shown separately: this does not mean they never had one.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population.', grain: 'group',
    requires: ['patient', { domain: 'encounter', dates: true }], dates: true,
    params: filters(),
    english: 'How long is it since the last recorded encounter of {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `last AS (SELECT pop.patient_id, (SELECT d FROM ref) - max(en.start_date)::date AS days
  FROM pop LEFT JOIN en ON en.patient_id = pop.patient_id GROUP BY 1)`,
    sql: () => `SELECT CASE WHEN days IS NULL THEN 'no dated encounter' WHEN days <= 30 THEN '0–30 days' WHEN days <= 90 THEN '31–90 days'
    WHEN days <= 180 THEN '91–180 days' WHEN days <= 365 THEN '181–365 days' ELSE 'over 365 days' END AS since_last_encounter,
  count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / sum(count(DISTINCT patient_id)) OVER (), 1) AS percent
FROM last GROUP BY 1 ORDER BY min(days) NULLS LAST`
  },
  {
    id: 'allergy-distribution', version: 1, title: 'Allergies by substance and severity', category: 'Allergies',
    description: 'The recorded allergy substances and severities, with the number of patients, the number of records and the share of the population.',
    limitations: ['Substances are grouped by their recorded name, ignoring capitals; different names for one substance are listed separately.', 'No record does not mean no allergy. An entry such as "no known allergy", if recorded as a substance, is listed like any other.'],
    unit: 'patients', denominator: SHARE_NOTE, grain: 'group', requires: ['patient', 'allergy'],
    params: { ...filters(), top: { type: 'integer', min: 1, max: 200, default: 20, label: 'How many rows to show' } },
    english: 'What are the {top} most common allergy substance and severity combinations recorded for {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `alg AS (SELECT DISTINCT ON (patient_id, k) patient_id, substance, severity FROM (
  SELECT patient_id, btrim(substance) AS substance, lower(btrim(severity)) AS severity, ${KEY} FROM al WHERE ${inPop}) s ORDER BY patient_id, k)`,
    sql: t => `SELECT coalesce(nullif(min(substance), ''), 'unknown') AS substance, coalesce(nullif(severity, ''), 'unknown') AS severity,
  count(DISTINCT patient_id)::int AS patients, count(*)::int AS records, ${share} AS percent
FROM alg GROUP BY lower(substance), 2 ORDER BY 3 DESC, 1, 2 LIMIT ${t.bind(t.param('top'))}::int`
  }
];
