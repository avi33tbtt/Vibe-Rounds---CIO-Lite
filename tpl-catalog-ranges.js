'use strict';
// Abnormal / high / low results using the reference ranges (blueprint §11, no. 12). One test and one unit, V4 (the age at
// the result date picks the range). Same order as the patient explorer (public/patients.js, lab-ranges.js): range set on the
// Reference ranges tab, range on the result, the result's own flag, demo default, dictionary limit. The server reads the
// tab's ranges with the app connection and they are bound as one value: the query cannot read that table.
const LR = require('./lab-ranges');
const { LABS } = require('./terminology');

const filters = () => ({
  gender: { type: 'value', multi: true, label: 'Recorded gender' },
  age_min: { type: 'integer', min: 0, max: 130, label: 'Minimum age' },
  age_max: { type: 'integer', min: 0, max: 130, label: 'Maximum age' }
});

// The ranges that can apply to this code and unit, limits expressed in that unit. rank: 1 tab, 3 tab (converted unit),
// 5 demo, 6 demo (converted); 2 (range on the result) and 4 (flag) are in the SQL between them.
function candidates(code, unit, { reviewer = [], useDemo = true, useConvert = false } = {}) {
  const out = [];
  const add = (list, u, factor, rank, source) => list.forEach(r => {
    if (String(r.code).trim() !== code || String(r.unit || '').trim().toLowerCase() !== u.toLowerCase()) return;
    const lim = v => (v === null || v === undefined || v === '' ? null : Number(v) / factor);
    const open = v => (v === null || v === undefined || v === '' ? null : Number(v));
    out.push({ rank, source, ord: out.length, low: lim(r.low), high: lim(r.high), sex: r.sex || null, age_min: open(r.ageMin), age_max: open(r.ageMax) });
  });
  const alts = useConvert ? LR.convertAlts(code, unit) : [];
  add(reviewer, unit, 1, 1, 'reference ranges tab');
  alts.forEach(a => add(reviewer, a.unit, a.factor, 3, 'reference ranges tab (converted unit)'));
  if (useDemo) {
    add(LR.RANGE_SEED, unit, 1, 5, 'demo default (not clinician reviewed)');
    alts.forEach(a => add(LR.RANGE_SEED, a.unit, a.factor, 6, 'demo default (converted unit, not clinician reviewed)'));
  }
  const d = Object.values(LABS).find(x => x.code === code);
  if (d && (d.dir === 'high' || d.dir === 'low') && (!d.unit || d.unit === unit)) {
    out.push({ rank: 7, source: 'dictionary limit (not clinician reviewed)', ord: out.length, low: d.dir === 'low' ? d.thr : null, high: d.dir === 'high' ? d.thr : null, sex: null, age_min: null, age_max: null });
  }
  return out;
}

// a number inside the result's first referenceRange, only in the result's unit (or with no unit)
const limit = side => `CASE WHEN jsonb_typeof(j->'referenceRange'->0->'${side}'->'value') = 'number' AND lower(coalesce(j->'referenceRange'->0->'${side}'->>'unit', unit)) = lower(unit)
    THEN (j->'referenceRange'->0->'${side}'->>'value')::numeric END`;

module.exports = [
  {
    id: 'abnormal-results', version: 1, title: 'High, low and abnormal results', category: 'Tests',
    description: 'How many results of one test, in one unit, are high, low, abnormal, normal or not judged, with the range used and where it came from.',
    limitations: ['Range order: the Reference ranges tab, the range on the result, the result’s own flag, the demo default, the dictionary limit. Demo defaults and dictionary limits are not clinician reviewed. Not for clinical use.',
      'Percentages are of results, not patients: a patient can be in several rows. A range in another unit is not used unless unit conversion is on (the range on a result is never converted).'],
    unit: 'results', grain: 'group', requires: ['patient', 'observation'], dates: true,
    params: { ...filters(),
      measure: { type: 'concept', domain: 'observation', required: true, label: 'Test' },
      unit: { type: 'value', required: true, source: 'observation-units', for: 'measure', label: 'Unit' } },
    example: { measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' }, unit: '%' },
    english: 'How many {measure} results in {unit} are high, low or abnormal among {population}[, recorded as {gender}][, {age}]?',
    ctes: t => {
      const m = t.param('measure'), unit = t.param('unit');
      const code = t.bind(m.code), system = t.bind(m.system === undefined ? null : m.system), u = t.bind(unit);
      const ranges = t.bind(JSON.stringify(candidates(String(m.code).trim(), String(unit).trim(), t.ranges)));
      return `obs AS (SELECT DISTINCT ON (patient_id, k) patient_id, value, unit, j, effective_date FROM (
  SELECT patient_id, value, btrim(unit) AS unit, j, effective_date, coalesce(j->>'id', concat_ws('|', value::text, unit, effective_date::text)) AS k FROM ob
  WHERE btrim(code) = ${code}::text AND code_system IS NOT DISTINCT FROM ${system}::text AND btrim(unit) = ${u}::text AND value IS NOT NULL
    AND patient_id IN (SELECT patient_id FROM pop)) s ORDER BY patient_id, k),
res AS (SELECT row_number() OVER () AS n, obs.patient_id, value,
  CASE lower(btrim(pop.gender)) WHEN 'm' THEN 'M' WHEN 'male' THEN 'M' WHEN 'f' THEN 'F' WHEN 'female' THEN 'F' END AS sex,
  coalesce(date_part('year', age(obs.effective_date::date, pop.birth_date))::int, pop.age) AS at_age,
  obs.effective_date::date AS day,
  ${limit('low')} AS src_low,
  ${limit('high')} AS src_high,
  upper(coalesce(j->'interpretation'->0->'coding'->0->>'code', j->'interpretation'->0->>'text')) AS src_flag
  FROM obs JOIN pop ON pop.patient_id = obs.patient_id),
rng AS (SELECT * FROM jsonb_to_recordset(${ranges}::jsonb) AS x(rank int, source text, ord int, low numeric, high numeric, sex text, age_min numeric, age_max numeric)),
found AS (SELECT res.n, rng.rank, rng.source, rng.ord, rng.low, rng.high, NULL::text AS flag,
    CASE WHEN rng.sex IS NULL THEN 0 ELSE 2 END + CASE WHEN rng.age_min IS NULL AND rng.age_max IS NULL THEN 0 ELSE 1 END AS fit, coalesce(rng.age_max, 130) - coalesce(rng.age_min, 0) AS width
  FROM res JOIN rng ON (rng.sex IS NULL OR rng.sex = res.sex) AND (rng.age_min IS NULL OR res.at_age >= rng.age_min) AND (rng.age_max IS NULL OR res.at_age < rng.age_max)
  UNION ALL SELECT n, 2, 'range on the result', 0, src_low, src_high, NULL, 0, 0 FROM res WHERE src_low IS NOT NULL OR src_high IS NOT NULL
  UNION ALL SELECT n, 4, 'flag on the result', 0, NULL, NULL, CASE WHEN src_flag IN ('H', 'HH', 'HU', '>') THEN 'high' WHEN src_flag IN ('L', 'LL', 'LU', '<') THEN 'low' WHEN src_flag IN ('A', 'AA') THEN 'abnormal' ELSE 'normal' END, 0, 0
    FROM res WHERE src_flag IN ('H', 'HH', 'HU', '>', 'L', 'LL', 'LU', '<', 'A', 'AA', 'N')),
best AS (SELECT DISTINCT ON (n) * FROM found ORDER BY n, rank, fit DESC, width, ord),
judged AS (SELECT res.patient_id, res.day, res.value, coalesce(best.flag, CASE WHEN best.n IS NULL THEN 'not judged' WHEN res.value > best.high THEN 'high' WHEN res.value < best.low THEN 'low' ELSE 'normal' END) AS result_flag,
  coalesce(best.source, 'no range') AS range_source, best.low AS range_low, best.high AS range_high
  FROM res LEFT JOIN best ON best.n = res.n)`;
    },
    sql: () => `SELECT result_flag, range_source, round(range_low, 3)::float8 AS range_low, round(range_high, 3)::float8 AS range_high,
  count(DISTINCT patient_id)::int AS patients, count(*)::int AS results, round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS percent_of_results
FROM judged GROUP BY result_flag, range_source, range_low, range_high ORDER BY 1, 2, 3, 4`
  }
];
module.exports.candidates = candidates;
