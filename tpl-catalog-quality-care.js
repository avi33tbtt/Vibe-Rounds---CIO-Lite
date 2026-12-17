'use strict';
// Care quality templates (task P05; blueprint §10 family 20). Same definition format as the others. Views dx, ob, rx, en, ref.
// Each counts what is recorded: a missing record does not show that care was not given.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';
const is = (t, key) => { const c = t.param(key); return `btrim(code) = ${t.bind(c.code)}::text AND code_system IS NOT DISTINCT FROM ${t.bind(c.system === undefined ? null : c.system)}::text`; };
const concept = (domain, label) => ({ type: 'concept', domain, required: true, label });
const diagnosis = { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' };
const measure = { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' };
const medication = { domain: 'medication', system: 'http://www.nlm.nih.gov/research/umls/rxnorm', code: '860975', display: 'Metformin' };
const share = total => `round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM ${total}), 0), 1)`;
const withDx = t => `has AS (SELECT patient_id, min(onset_date)::date AS start FROM dx WHERE ${is(t, 'diagnosis')} AND ${inPop} GROUP BY 1)`;

module.exports = [
  {
    id: 'overdue-test', version: 1, title: 'Patients overdue for a test', category: 'Care quality',
    description: 'For patients with a diagnosis, whether their latest record of a test is recent, older than the chosen number of months, or absent.',
    limitations: ['Months are counted back from the latest clinical date in the data, not from today. The interval is your choice, not a guideline. A test with no date counts as none recorded.'],
    unit: 'patients', denominator: 'Percentages are of patients with the diagnosis.', grain: 'group',
    requires: ['patient', 'diagnosis', { domain: 'observation', dates: true }], dates: true,
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis'), measure: concept('observation', 'Test'), months: { type: 'integer', min: 1, max: 120, default: 12, label: 'Overdue after how many months' } },
    example: { diagnosis, measure },
    english: 'Which {population}[, recorded as {gender}][, {age}] with a recorded diagnosis of {diagnosis} have had no {measure} in the last {months} months?',
    ctes: t => `${withDx(t)},
seen AS (SELECT patient_id, max(effective_date)::date AS latest FROM ob WHERE ${is(t, 'measure')} AND effective_date::date <= (SELECT d FROM ref) GROUP BY 1),
st AS (SELECT has.patient_id, CASE WHEN latest IS NULL THEN '3 none recorded' WHEN latest > ((SELECT d FROM ref) - make_interval(months => ${t.bind(t.param('months'))}::int))::date THEN '1 up to date' ELSE '2 overdue' END AS status
  FROM has LEFT JOIN seen ON seen.patient_id = has.patient_id)`,
    sql: () => `SELECT status, count(DISTINCT patient_id)::int AS patients, ${share('st')} AS percent FROM st GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'follow-up-visit', version: 1, title: 'Follow-up visit after diagnosis', category: 'Care quality',
    description: 'Whether patients had an encounter within the chosen number of days after their first dated diagnosis.',
    limitations: ['Any encounter type counts; one on the day of diagnosis does not. "Too recent to tell" means the data ends before the window does and no visit is recorded yet.'],
    unit: 'patients', denominator: 'Percentages are of patients with a dated record of the diagnosis.', grain: 'group',
    requires: ['patient', { domain: 'diagnosis', dates: true }, { domain: 'encounter', dates: true }], dates: true,
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis'), days: { type: 'integer', min: 1, max: 365, default: 30, label: 'Within how many days' } },
    example: { diagnosis },
    english: 'How many {population}[, recorded as {gender}][, {age}] had a visit within {days} days of the first recorded {diagnosis}?',
    ctes: t => { const days = t.bind(t.param('days')) + '::int'; return `${withDx(t)},
st AS (SELECT patient_id, CASE WHEN EXISTS (SELECT 1 FROM en e WHERE e.patient_id = has.patient_id AND e.start_date::date > has.start AND e.start_date::date <= has.start + ${days}) THEN '1 visit recorded'
  WHEN start + ${days} > (SELECT d FROM ref) THEN '3 too recent to tell' ELSE '2 no visit recorded' END AS status FROM has WHERE start IS NOT NULL)`; },
    sql: () => `SELECT status, count(DISTINCT patient_id)::int AS patients, ${share('st')} AS percent FROM st GROUP BY 1 ORDER BY 1`
  },
  {
    id: 'pathway-funnel', version: 1, title: 'Pathway completion: diagnosis, test, medication', category: 'Care quality',
    description: 'How many patients with a diagnosis then had a test, and after that test had a medication recorded.',
    limitations: ['Each step must be dated on or after the one before. A patient treated before being tested does not reach the last step. No time limit is applied between steps.'],
    unit: 'patients', denominator: 'Percentages are of patients with a dated record of the diagnosis.', grain: 'group',
    requires: ['patient', { domain: 'diagnosis', dates: true }, { domain: 'observation', dates: true }, { domain: 'medication', dates: true }], dates: true,
    params: { ...filters(), diagnosis: concept('diagnosis', 'Diagnosis'), measure: concept('observation', 'Test'), medication: concept('medication', 'Medication') },
    example: { diagnosis, measure, medication },
    english: 'How many {population}[, recorded as {gender}][, {age}] went from {diagnosis} to {measure} and then to {medication}?',
    ctes: t => `${withDx(t)},
s1 AS (SELECT patient_id, start AS day FROM has WHERE start IS NOT NULL),
s2 AS (SELECT s1.patient_id, min(x.day) AS day FROM s1 JOIN (SELECT patient_id, effective_date::date AS day FROM ob WHERE ${is(t, 'measure')}) x ON x.patient_id = s1.patient_id AND x.day >= s1.day GROUP BY 1),
s3 AS (SELECT DISTINCT s2.patient_id FROM s2 JOIN (SELECT patient_id, prescribed_date::date AS day FROM rx WHERE ${is(t, 'medication')}) x ON x.patient_id = s2.patient_id AND x.day >= s2.day),
steps AS (SELECT patient_id, '1 diagnosis' AS step FROM s1 UNION ALL SELECT patient_id, '2 then the test' FROM s2 UNION ALL SELECT patient_id, '3 then the medication' FROM s3)`,
    sql: () => `SELECT step, count(DISTINCT patient_id)::int AS patients, ${share('s1')} AS percent FROM steps GROUP BY 1 ORDER BY 1`
  }
];
