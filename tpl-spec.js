'use strict';
// Analytics templates: the specification (blueprint §5), version 1.0. One specification is the source of both the English
// question and the SQL. It is checked against its template definition, unknown keys are refused, and it is put into one
// canonical form (fixed key order, defaults filled in) so that the same choices always give the same spec_hash.
// It holds a patient identifier only for a parameter of type patient (patient-level charts); such runs are never saved.
//
// definition = { id, version, title, population?: ['all', 'diagnosis'], params: { key: rule } }
// rule = { type, required?, default?, ... }
//   integer | number   { min?, max? }                      keys x_min / x_max are also checked against each other
//   boolean
//   choice             { options: [..], multi?, max? }     multi keeps the given order (group by, statistics)
//   value              { multi?, max? }                    text taken from the data (gender, unit, encounter class)
//   concept            { domain, multi?, max? }
//   patient            {}                                  one patient id
//   period             {}                                  relative to the as-of date, or from / to dates
//
// Self-test: node tpl-spec.js --selftest
const crypto = require('crypto');

const SPEC_VERSION = '1.0';
const DOMAINS = ['diagnosis', 'observation', 'medication', 'procedure', 'immunization', 'allergy'];
const GRAINS = ['patient', 'group', 'record', 'encounter'];
const VISUALS = ['table', 'bar'];
const PERIOD_UNITS = ['day', 'month', 'year'];
const MAX_LIST = 20, MAX_CONDITIONS = 10;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const absent = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
const CONTROL = /[\u0000-\u001f]/;

// -> { ok: true, spec, hash } | { ok: false, errors: [{ path, message }] }
function validate(input, definition) {
  const errors = [];
  const fail = (path, message) => { errors.push({ path, message }); };
  const only = (obj, keys, path) => Object.keys(obj).forEach(k => { if (!keys.includes(k)) fail(path ? path + '.' + k : k, 'Unknown property.'); });
  const section = (v, keys, path) => {
    if (v === undefined || v === null) return {};
    if (!isObject(v)) { fail(path, 'Must be an object.'); return {}; }
    only(v, keys, path);
    return v;
  };
  const text = (v, path, max = 200) => {
    if (typeof v !== 'string') { fail(path, 'Must be text.'); return null; }
    const s = v.trim();
    if (!s || s.length > max || CONTROL.test(s)) { fail(path, `Must be 1 to ${max} characters of plain text.`); return null; }
    return s;
  };
  const oneOf = (v, list, path) => { if (list.includes(v)) return v; fail(path, 'Must be one of ' + list.join(', ') + '.'); return null; };
  const date = (v, path) => {
    const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
    if (!ok) fail(path, 'Must be a date as YYYY-MM-DD.');
    return ok ? v : null;
  };

  // A concept is its code system + code; the display text is for people. system is null when the record has none.
  function concept(v, domain, path) {
    if (!isObject(v)) { fail(path, 'Must be a concept.'); return null; }
    only(v, ['domain', 'system', 'code', 'display', 'version', 'origin'], path);
    const out = {
      domain: oneOf(v.domain, domain ? [domain] : DOMAINS, path + '.domain'),
      system: v.system === null ? null : text(v.system, path + '.system', 300),
      code: text(v.code, path + '.code', 100),
      display: absent(v.display) ? null : text(v.display, path + '.display', 500)
    };
    if (!absent(v.version)) out.version = text(v.version, path + '.version', 100);
    if (!absent(v.origin)) out.origin = oneOf(v.origin, ['source', 'enriched', 'finding'], path + '.origin');
    return out;
  }
  const conceptKey = c => JSON.stringify([c.domain, c.system, c.code]);

  // A list of single values, without repeats. sort: the order carries no meaning, so fix it
  function list(v, max, path, each, key, sort) {
    if (!Array.isArray(v)) { fail(path, 'Must be a list.'); return []; }
    if (v.length > max) { fail(path, `At most ${max} entries.`); return []; }
    const seen = new Map();
    v.forEach((x, i) => { const y = each(x, `${path}[${i}]`); if (y !== null && !seen.has(key(y))) seen.set(key(y), y); });
    const out = [...seen.values()];
    return sort ? out.sort((a, b) => (key(a) < key(b) ? -1 : 1)) : out;
  }
  const conceptList = (v, domain, max, path) => list(v, max, path, (x, p) => concept(x, domain, p), conceptKey, true);

  function period(v, path) {
    if (!isObject(v)) { fail(path, 'Must be a period.'); return null; }
    if (v.kind === 'relative') {
      only(v, ['kind', 'value', 'unit', 'anchor'], path);
      if (!Number.isInteger(v.value) || v.value < 1 || v.value > 1200) fail(path + '.value', 'Must be a whole number from 1 to 1200.');
      if (v.anchor !== undefined && v.anchor !== 'scope_as_of') fail(path + '.anchor', 'Must be scope_as_of.');
      return { kind: 'relative', value: v.value, unit: oneOf(v.unit, PERIOD_UNITS, path + '.unit'), anchor: 'scope_as_of' };
    }
    if (v.kind === 'absolute') {
      only(v, ['kind', 'from', 'to'], path);
      const from = date(v.from, path + '.from'), to = date(v.to, path + '.to');
      if (from && to && from > to) fail(path, 'The start date is after the end date.');
      return { kind: 'absolute', from, to };
    }
    fail(path + '.kind', 'Must be relative or absolute.');
    return null;
  }

  function value(v, rule, path) {
    if (rule.type === 'integer' || rule.type === 'number') {
      const ok = typeof v === 'number' && Number.isFinite(v) && (rule.type === 'number' || Number.isInteger(v));
      if (!ok) fail(path, rule.type === 'integer' ? 'Must be a whole number.' : 'Must be a number.');
      else if ((rule.min !== undefined && v < rule.min) || (rule.max !== undefined && v > rule.max)) fail(path, `Must be from ${rule.min} to ${rule.max}.`);
      return ok ? v : null;
    }
    if (rule.type === 'boolean') { if (typeof v !== 'boolean') fail(path, 'Must be true or false.'); return v === true; }
    if (rule.type === 'period') return period(v, path);
    if (rule.type === 'patient') return text(v, path);   // one patient id, for patient-level charts; bound, never put in SQL
    if (rule.type === 'concept') return rule.multi ? conceptList(v, rule.domain, rule.max || MAX_LIST, path) : concept(v, rule.domain, path);
    const each = rule.type === 'choice' ? (x, p) => oneOf(x, rule.options, p) : (x, p) => text(x, p);
    if (rule.type !== 'choice' && rule.type !== 'value') throw new Error('Unknown parameter type in a definition: ' + rule.type);
    return rule.multi ? list(v, rule.max || MAX_LIST, path, each, x => x, rule.type === 'value') : each(v, path);
  }

  const done = spec => errors.length ? { ok: false, errors } : { ok: true, spec, hash: hashOf(spec) };
  if (!definition) return { ok: false, errors: [{ path: 'template_id', message: 'Unknown template.' }] };
  if (!isObject(input)) return { ok: false, errors: [{ path: '', message: 'The specification must be an object.' }] };
  only(input, ['spec_version', 'template_id', 'template_version', 'title', 'scope', 'population', 'parameters', 'output'], '');
  if (input.spec_version !== SPEC_VERSION) fail('spec_version', `Must be "${SPEC_VERSION}".`);
  if (input.template_id !== definition.id) fail('template_id', 'Does not match the template.');
  if (input.template_version !== definition.version) fail('template_version', `This template is at version ${definition.version}.`);
  const title = absent(input.title) ? definition.title : text(input.title, 'title');

  const s = section(input.scope, ['population_source', 'batch_id', 'as_of', 'cohort'], 'scope');
  if (s.population_source !== undefined && s.population_source !== 'selected_batch') fail('scope.population_source', 'Must be selected_batch.');
  if (s.as_of !== undefined && s.as_of !== 'scope') fail('scope.as_of', 'Must be scope.');
  let cohort = null;
  if (s.cohort !== undefined && s.cohort !== null) {
    const c = section(s.cohort, ['id', 'name'], 'scope.cohort');
    cohort = { id: text(c.id, 'scope.cohort.id', 20), name: text(c.name, 'scope.cohort.name', 100) };
  }
  const scope = { population_source: 'selected_batch', batch_id: absent(s.batch_id) ? null : text(s.batch_id, 'scope.batch_id'), as_of: 'scope', cohort };

  const p = section(input.population, ['cohort_type', 'concept', 'include', 'exclude'], 'population');
  const type = oneOf(p.cohort_type === undefined ? 'all' : p.cohort_type, definition.population || ['all'], 'population.cohort_type');
  let main = null;
  if (type === 'all') { if (!absent(p.concept)) fail('population.concept', 'Not used when the population is all patients.'); }
  else if (type) main = concept(p.concept, type, 'population.concept');
  const population = { cohort_type: type, concept: main,
    include: conceptList(p.include || [], null, MAX_CONDITIONS, 'population.include'),
    exclude: conceptList(p.exclude || [], null, MAX_CONDITIONS, 'population.exclude') };
  if (population.include.some(a => population.exclude.some(b => conceptKey(a) === conceptKey(b)))) fail('population.exclude', 'A concept is both included and excluded.');

  const rules = definition.params || {};
  const given = section(input.parameters, Object.keys(rules), 'parameters');
  const parameters = {};
  for (const key of Object.keys(rules).sort()) {
    const rule = rules[key], path = 'parameters.' + key;
    const raw = Object.hasOwn(given, key) ? given[key] : rule.default;
    if (absent(raw)) { if (rule.required) fail(path, 'This value is needed.'); continue; }
    parameters[key] = value(raw, rule, path);
  }
  for (const key of Object.keys(parameters)) {
    const other = key.replace(/_min$/, '_max');
    if (other !== key && typeof parameters[other] === 'number' && parameters[key] > parameters[other]) fail('parameters.' + key, 'The minimum is above the maximum.');
  }

  const o = section(input.output, ['grain', 'include_case_drilldown', 'visualization'], 'output');
  if (o.include_case_drilldown !== undefined && typeof o.include_case_drilldown !== 'boolean') fail('output.include_case_drilldown', 'Must be true or false.');
  const output = {
    grain: oneOf(o.grain === undefined ? definition.grain || 'group' : o.grain, GRAINS, 'output.grain'),
    include_case_drilldown: o.include_case_drilldown === true,
    visualization: list(o.visualization || ['table'], VISUALS.length, 'output.visualization', (x, path) => oneOf(x, VISUALS, path), x => x, true)
  };

  return done({ spec_version: SPEC_VERSION, template_id: definition.id, template_version: definition.version, title, scope, population, parameters, output });
}

// Keys in a fixed order at every level. The title is a label, so it is not part of the hash.
const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
  : isObject(v) ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v);
const hashOf = spec => crypto.createHash('sha256').update(stable({ ...spec, title: undefined })).digest('hex');

module.exports = { validate, hashOf, SPEC_VERSION, DOMAINS };

module.exports.selftest = () => {
  const assert = require('assert');
  const def = { id: 'lab', version: 1, title: 'Lab by group', population: ['all', 'diagnosis'], params: {
    age_min: { type: 'integer', min: 0, max: 130 }, age_max: { type: 'integer', min: 0, max: 130 }, period: { type: 'period' },
    measure: { type: 'concept', domain: 'observation', required: true }, group_by: { type: 'choice', options: ['gender', 'age_band'], multi: true, default: ['gender'] },
    units: { type: 'value', multi: true }, statistic: { type: 'choice', options: ['mean', 'median'], default: 'mean' } } };
  const dm = { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' };
  const a1c = { domain: 'observation', system: 'http://loinc.org', code: '4548-4', display: 'HbA1c' };
  const good = () => ({ spec_version: '1.0', template_id: 'lab', template_version: 1, population: { cohort_type: 'diagnosis', concept: dm },
    parameters: { measure: a1c, age_min: 30, age_max: 70, units: ['b', 'a', 'a'], period: { kind: 'relative', value: 12, unit: 'month' } } });
  const r = validate(good(), def);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepStrictEqual(r.spec.parameters.group_by, ['gender']);
  assert.deepStrictEqual(r.spec.parameters.units, ['a', 'b']);
  assert.strictEqual(r.spec.parameters.period.anchor, 'scope_as_of');
  assert.strictEqual(validate(r.spec, def).hash, r.hash);                       // canonical form is stable
  assert.strictEqual(validate({ ...good(), title: 'Mine' }, def).hash, r.hash);
  const changed = good(); changed.parameters.age_min = 40;
  assert.notStrictEqual(validate(changed, def).hash, r.hash);
  const bad = (edit, path) => { const s = good(); edit(s); const x = validate(s, def); assert.ok(!x.ok && x.errors.some(e => e.path === path), path + ' ' + JSON.stringify(x.errors)); };
  bad(s => { s.sql = 'SELECT 1'; }, 'sql');
  bad(s => { s.parameters.table = 'users'; }, 'parameters.table');
  bad(s => { s.parameters = JSON.parse('{"__proto__": 1}'); }, 'parameters.__proto__');
  bad(s => { s.spec_version = '2.0'; }, 'spec_version');
  bad(s => { s.template_version = 2; }, 'template_version');
  bad(s => { delete s.parameters.measure; }, 'parameters.measure');
  bad(s => { s.parameters.measure = dm; }, 'parameters.measure.domain');
  bad(s => { s.parameters.age_min = 80; }, 'parameters.age_min');
  bad(s => { s.parameters.age_max = '70'; }, 'parameters.age_max');
  bad(s => { s.parameters.group_by = ['password']; }, 'parameters.group_by[0]');
  bad(s => { s.parameters.period = { kind: 'absolute', from: '2026-02-30', to: '2026-03-01' }; }, 'parameters.period.from');
  bad(s => { s.parameters.period = { kind: 'absolute', from: '2026-03-02', to: '2026-03-01' }; }, 'parameters.period');
  bad(s => { s.population = { cohort_type: 'all', concept: dm }; }, 'population.concept');
  bad(s => { s.population.include = [dm]; s.population.exclude = [dm]; }, 'population.exclude');
  assert.ok(!validate(good(), undefined).ok);
  console.log('tpl-spec.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
