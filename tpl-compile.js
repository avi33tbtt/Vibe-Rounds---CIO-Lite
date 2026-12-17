'use strict';
// Analytics templates: the SQL compiler (blueprint §7). A checked specification (tpl-spec.js) and its definition give
// { sql, values, mode, drilldown }. Every user-chosen value is bound as $1, $2, ...; the SQL text comes only from here and
// from the definition, which is code. The result must pass checkQuery and runs behind the scoped views (custom-views.js).
//
// A definition adds to the fields used by tpl-spec.js and tpl-english.js:
//   sql(t)     returns one SELECT reading the CTE `pop` (patient_id, gender, birth_date, age): the chosen patients.
//              t.param(key) reads a parameter, t.bind(value) returns its placeholder. Every parameter given must be read,
//              so the English question can never name a choice the SQL ignores.
//   ctes(t)    optional: more named steps after pop, as text 'name AS (SELECT ...), name2 AS (...)' (same t as sql)
//   t.ranges   the Reference ranges tab ({ reviewer, useDemo, useConvert }), from options.ranges; may be undefined
//   notes      optional: sentences added to the warnings of every run
//   check(p)   optional: returns { path, message } when the parameters clash with each other, else null
//   dates      true when the SQL reads event dates (V4; a period parameter does the same)
//   insurance  true when it reads cv / cl (no enriched codes there)
// Population filters handled here for every template: parameters gender (value, multi), age_min, age_max.
//
// Self-test: node tpl-compile.js --selftest
const { validate } = require('./tpl-spec');
const { checkQuery, drilldownSql } = require('./sql-guard');

// whole years at the as-of date; a birth date after it is impossible, so the age is unknown
const AGE = 'CASE WHEN p.birth_date <= (SELECT d FROM ref) THEN date_part(\'year\', age((SELECT d FROM ref), p.birth_date))::int END';

const fail = (path, message) => ({ ok: false, errors: [{ path, message }] });

// options.enrich: the enrichment domains to use (V3 / V5), empty for source codes only
// -> { ok: true, sql, values, mode, title, spec, spec_hash, drilldown, drilldownReason, warnings } | { ok: false, errors }
function compile(input, definition, options = {}) {
  const checked = validate(input, definition);
  if (!checked.ok) return checked;
  const { spec, hash } = checked, params = spec.parameters;

  // Include / exclude conditions are not compiled yet: refuse them rather than drop them
  const pop = spec.population;
  for (const k of ['include', 'exclude']) if (pop[k].length) return fail('population.' + k, 'This condition is not supported yet.');

  // a rule between parameters that one parameter alone cannot state: { path, message } or null
  const clash = definition.check && definition.check(params);
  if (clash) return fail(clash.path, clash.message);

  const values = [], used = new Set();
  const bind = v => '$' + values.push(v);
  const param = key => { used.add(key); return Object.hasOwn(params, key) ? params[key] : undefined; };

  const where = [], warnings = [];
  // A population by diagnosis (cohort_type 'diagnosis'): patients with a recorded diagnosis of this code and system, at any
  // time. Code and system are bound values; a missing system matches a missing system. It narrows `pop`, so every template
  // (counts, shares, results) reads the same patients. The active cohort still applies: the views are already scoped to it.
  if (pop.concept && pop.concept.origin === 'finding') {
    // a finding recorded as an observation: its coded value, or its own code
    const code = bind(pop.concept.code), system = bind(pop.concept.system === undefined ? null : pop.concept.system);
    where.push(`p.patient_id IN (SELECT patient_id FROM ob WHERE (j->'valueCodeableConcept'->'coding'->0->>'code' = ${code}::text AND j->'valueCodeableConcept'->'coding'->0->>'system' IS NOT DISTINCT FROM ${system}::text) OR (btrim(code) = ${code}::text AND code_system IS NOT DISTINCT FROM ${system}::text))`);
    warnings.push('The population is the patients with a recorded finding of ' + (pop.concept.display || 'code ' + pop.concept.code) + ' in their observations, at any time.');
  } else if (pop.concept) {
    where.push(`p.patient_id IN (SELECT patient_id FROM dx WHERE btrim(code) = ${bind(pop.concept.code)}::text AND code_system IS NOT DISTINCT FROM ${bind(pop.concept.system === undefined ? null : pop.concept.system)}::text)`);
    warnings.push('The population is the patients with a recorded diagnosis of ' + (pop.concept.display || 'code ' + pop.concept.code) + ' at any time. Related codes are not included.');
  }
  const gender = param('gender');
  if (gender !== undefined) where.push(`p.gender = ANY(${bind([].concat(gender))}::text[])`);
  const lo = param('age_min'), hi = param('age_max');
  if (lo !== undefined) where.push(`${AGE} >= ${bind(lo)}::int`);
  if (hi !== undefined) where.push(`${AGE} <= ${bind(hi)}::int`);
  if (lo !== undefined || hi !== undefined) warnings.push('Patients without a birth date are left out by the age filter.');

  // extra named steps after pop (for example the de-duplicated results): their values are bound after the population filters
  const extra = definition.ctes ? definition.ctes({ bind, param, spec, ranges: options.ranges }).trim() : '';
  const cte = `WITH pop AS (SELECT p.patient_id, p.gender, p.birth_date, ${AGE} AS age FROM p${where.length ? ' WHERE ' + where.join(' AND ') : ''})${extra ? ',\n' + extra : ''}`;
  const body = definition.sql({ bind, param, spec }).trim();
  const sql = `${cte}\n${body}`;

  warnings.push(...(definition.notes || []));
  const ignored = Object.keys(params).find(k => !used.has(k));
  if (ignored) return fail('parameters.' + ignored, 'This template does not use this value.');

  const enriched = !!(options.enrich && options.enrich.length);
  if (enriched && definition.insurance) return fail('scope', 'Insurance data is coded by construction: turn enrichment off.');
  const dated = !!definition.dates || Object.values(params).some(v => v && (v.kind === 'relative' || v.kind === 'absolute'));
  const mode = dated ? (enriched ? 'v5' : 'v4') : (enriched ? 'v3' : 'v2');

  const q = checkQuery(sql, mode);
  if (!q.ok) return fail('sql', q.error);
  const dd = drilldownSql(q.sql);
  return { ok: true, sql: q.sql, values, mode, title: spec.title, spec, spec_hash: hash, drilldown: !dd.error, drilldownReason: dd.error || null, warnings };
}

module.exports = { compile };

module.exports.selftest = () => {
  const assert = require('assert');
  const def = { id: 'count', version: 1, title: 'Count', params: { gender: { type: 'value', multi: true }, age_min: { type: 'integer', min: 0, max: 130 },
    age_max: { type: 'integer', min: 0, max: 130 } }, sql: () => 'SELECT count(DISTINCT patient_id)::int AS patients FROM pop' };
  const spec = (parameters, population) => ({ spec_version: '1.0', template_id: 'count', template_version: 1, parameters, population });

  const all = compile(spec({}), def);
  assert.ok(all.ok, JSON.stringify(all.errors));
  assert.deepStrictEqual([all.values, all.mode, all.drilldown], [[], 'v2', true]);
  assert.ok(!/ WHERE /.test(all.sql));

  const evil = "x'); DROP TABLE p; --";
  const f = compile(spec({ gender: ['female', evil], age_min: 30, age_max: 70 }), def);
  assert.ok(f.ok, JSON.stringify(f.errors));
  assert.deepStrictEqual(f.values, [['female', evil].sort(), 30, 70]);
  assert.ok(!f.sql.includes('female') && !f.sql.includes('DROP') && !/\b(30|70)\b/.test(f.sql));
  assert.ok(f.sql.includes('= ANY($1::text[])') && f.sql.includes('>= $2::int') && f.sql.includes('<= $3::int'));
  assert.strictEqual(f.warnings.length, 1);
  assert.ok(checkQuery(f.sql, f.mode).ok);

  assert.strictEqual(compile(spec({}), def, { enrich: ['dx'] }).mode, 'v3');
  assert.strictEqual(compile(spec({}), { ...def, dates: true }).mode, 'v4');
  assert.strictEqual(compile(spec({}), { ...def, dates: true }, { enrich: ['dx'] }).mode, 'v5');

  const no = (r, path) => assert.ok(!r.ok && r.errors[0].path === path, path + ' ' + JSON.stringify(r));
  const dm = { domain: 'diagnosis', system: 's', code: '1' };
  no(compile(spec({ age_min: '30' }), def), 'parameters.age_min');
  const dxDef = { ...def, population: ['all', 'diagnosis'] };
  const dxSpec = (parameters, concept) => spec(parameters, { cohort_type: 'diagnosis', concept });
  const byDx = compile(dxSpec({ gender: ['female'] }, { domain: 'diagnosis', system: 'http://snomed.info/sct', code: "44054006'; DROP TABLE dx; --", display: 'Diabetes' }), dxDef);
  assert.ok(byDx.ok, JSON.stringify(byDx.errors));
  assert.deepStrictEqual([byDx.values[0], byDx.values[1], byDx.values[2]], ["44054006'; DROP TABLE dx; --", 'http://snomed.info/sct', ['female']], 'diagnosis values come first, then the filters');
  assert.ok(/FROM dx WHERE btrim\(code\) = \$1::text AND code_system IS NOT DISTINCT FROM \$2::text\)/.test(byDx.sql) && !byDx.sql.includes('DROP') && byDx.mode === 'v2' && byDx.drilldown);
  assert.ok(byDx.warnings.some(w => /Diabetes/.test(w)));
  assert.strictEqual(compile(dxSpec({}, { domain: 'diagnosis', system: null, code: '1' }), dxDef).values[1], null, 'no system binds NULL');
  no(compile(dxSpec({}, { domain: 'diagnosis', system: 's', code: '1' }), def), 'population.cohort_type');   // this template has no diagnosis population
  no(compile(spec({}, { cohort_type: 'diagnosis' }), dxDef), 'population.concept');
  no(compile(spec({}, { include: [dm] }), def), 'population.include');
  no(compile(spec({}, { exclude: [dm] }), def), 'population.exclude');
  no(compile(spec({ top: 5 }), { ...def, params: { ...def.params, top: { type: 'integer' } } }), 'parameters.top');
  no(compile(spec({}), { ...def, sql: () => 'SELECT count(*) FROM users' }), 'sql');
  no(compile(spec({}), { ...def, sql: () => 'SELECT count(*) FROM dx WHERE onset_date IS NULL' }), 'sql');
  no(compile(spec({}), { ...def, insurance: true }, { enrich: ['dx'] }), 'scope');
  assert.strictEqual(compile(spec({}), { ...def, sql: () => 'SELECT avg(age) AS mean_age FROM pop' }).drilldown, false);
  no(compile(spec({ age_min: 5 }), { ...def, check: p => p.age_min === 5 ? { path: 'parameters.age_min', message: 'No.' } : null }), 'parameters.age_min');
  assert.ok(compile(spec({ age_min: 6 }), { ...def, check: p => p.age_min === 5 ? { path: 'x', message: 'No.' } : null }).ok);
  const ex = compile(spec({ age_min: 5 }), { ...def, ctes: t => `x AS (SELECT patient_id FROM pop WHERE age >= ${t.bind(1)}::int)`, notes: ['Note.'], sql: () => 'SELECT count(DISTINCT patient_id)::int AS patients FROM x' });
  assert.ok(ex.ok && /^WITH pop AS \(.*\),\nx AS \(SELECT/s.test(ex.sql) && ex.values.join() === '5,1' && ex.warnings.includes('Note.') && ex.drilldown, JSON.stringify(ex));
  console.log('tpl-compile.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
