'use strict';
// Analytics templates about insurance (blueprint §11, nos. 21 and 22). Views cv and cl, so V2 (V4 with a period) only.
// A record imported into two batches of a group counts once: claims are kept once per patient and claim id, coverage once per patient and payer type. Amounts of different currencies are never added together.
const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});
const inPop = 'patient_id IN (SELECT patient_id FROM pop)';

// claims that were withdrawn or never issued are not use and not money
const claims = t => {
  const p = t.param('period');
  let during = '';
  if (p && p.kind === 'absolute') during = ` AND service_start::date BETWEEN ${t.bind(p.from)}::date AND ${t.bind(p.to)}::date`;
  else if (p) during = ` AND service_start::date > ((SELECT d FROM ref) - ${t.bind(`${p.value} ${p.unit}`)}::interval)::date AND service_start::date <= (SELECT d FROM ref)`;
  return `clm AS (SELECT DISTINCT ON (patient_id, claim_id) patient_id, coalesce(nullif(claim_type, ''), 'unknown') AS claim_type, outcome,
  billed_amount, allowed_amount, paid_amount, patient_amount, coalesce(nullif(currency, ''), 'unknown') AS currency
  FROM cl WHERE ${inPop} AND coalesce(lower(status), '') NOT IN ('cancelled', 'draft', 'entered-in-error')${during} ORDER BY patient_id, claim_id)`;
};
const CLAIM_NOTES = ['Cancelled, draft and entered-in-error claims are left out. With a period, claims are placed by their service start date and those without one are left out.',
  'Claims are as imported (or synthetic): not for billing, pricing or reimbursement decisions.'];

const AMOUNTS = { paid: 'paid_amount', billed: 'billed_amount', allowed: 'allowed_amount', patient: 'patient_amount' };

module.exports = [
  {
    id: 'payer-distribution', version: 1, title: 'Payer distribution', category: 'Insurance and claims',
    description: 'For each recorded payer type: the number of patients and the share of the population. Patients with no coverage record are shown separately.',
    limitations: ['All coverage records at any time, not only the current one. A patient with several payer types is counted under each, so the shares can add to more than 100.', 'No coverage record does not mean uninsured.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population.', grain: 'group',
    requires: ['patient', 'coverage'], insurance: true,
    params: filters(),
    english: 'Which payer types cover {population}[, recorded as {gender}][, {age}]?',
    ctes: () => `cov AS (SELECT DISTINCT patient_id, payer_type_code FROM cv WHERE ${inPop}),
pay AS (SELECT pop.patient_id, CASE WHEN cov.patient_id IS NULL THEN 'no coverage record' ELSE coalesce(nullif(btrim(cov.payer_type_code), ''), 'unknown') END AS payer_type
  FROM pop LEFT JOIN cov ON cov.patient_id = pop.patient_id)`,
    sql: () => `SELECT payer_type, count(DISTINCT patient_id)::int AS patients,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1) AS percent
FROM pay GROUP BY 1 ORDER BY 2 DESC, 1`
  },
  {
    id: 'claims-use', version: 1, title: 'Claims by type', category: 'Insurance and claims',
    description: 'For each claim type: the number of patients, claims and denied claims, and the share of the population with a claim.',
    limitations: [...CLAIM_NOTES, 'A claim is "denied" only where the import marked it so. Pre-authorisations cannot be told apart from claims.'],
    unit: 'patients', denominator: 'Percentages are of all the patients in the population, with or without a claim.', grain: 'group',
    requires: ['patient', 'eob'], insurance: true,
    params: { ...filters(), period: { type: 'period', label: 'Period' } },
    english: 'How many patients and claims of each type are recorded for {population}[, recorded as {gender}][, {age}][, {period}]?',
    ctes: claims,
    sql: () => `SELECT claim_type, count(DISTINCT patient_id)::int AS patients, count(*)::int AS claims,
  sum(CASE WHEN outcome = 'denied' THEN 1 ELSE 0 END)::int AS denied_claims,
  round(100.0 * count(DISTINCT patient_id) / nullif((SELECT count(*) FROM pop), 0), 1) AS percent
FROM clm GROUP BY 1 ORDER BY 3 DESC, 1`
  },
  {
    id: 'claim-amounts', version: 1, title: 'Claim amounts', category: 'Insurance and claims',
    description: 'Total, mean and median of the paid, billed, allowed or patient-share amount, per currency and claim type.',
    limitations: [...CLAIM_NOTES, 'A claim without the chosen amount is left out of the total, mean and median and counted in claims_without_amount; it is not taken as zero.', 'Currencies are never converted or added together.'],
    unit: 'claims', denominator: 'Total, mean and median are over the claims that state the amount.', grain: 'group',
    requires: ['patient', 'eob'], insurance: true,
    params: { ...filters(), amount: { type: 'choice', options: Object.keys(AMOUNTS), default: 'paid', label: 'Amount', labels: { paid: 'paid', billed: 'billed', allowed: 'allowed', patient: 'patient share' } }, period: { type: 'period', label: 'Period' } },
    english: 'What are the total, mean and median {amount} amounts of claims for {population}[, recorded as {gender}][, {age}][, {period}]?',
    ctes: claims,
    sql: t => {
      const col = AMOUNTS[t.param('amount') || 'paid'];
      return `SELECT currency, claim_type, count(DISTINCT patient_id)::int AS patients, count(${col})::int AS claims_with_amount,
  (count(*) - count(${col}))::int AS claims_without_amount, round(sum(${col}), 2) AS total, round(avg(${col}), 2) AS mean,
  round(percentile_cont(0.5) WITHIN GROUP (ORDER BY ${col})::numeric, 2) AS median
FROM clm GROUP BY 1, 2 ORDER BY 1, 2`;
    }
  }
];
