'use strict';
// Analytics templates: the catalog and the preview. The browser sends a specification, never SQL; the English question and
// the SQL are both made from it here. Preview runs nothing (running is POST /api/templates/run, not built yet).
//
//   GET  /api/templates          -> { templates: [{ id, version, title, category, description }] }
//   GET  /api/templates/:id      -> { template: { ..., unit, grain, population, params } }
//   POST /api/templates/preview  { spec } -> { english, sql, values, mode, drilldown, spec, spec_hash, warnings, errors }
//        A specification that does not check out answers with errors: [{ path, message }] and no SQL.
//
// The population is the picker's (spec.scope.batch_id). An active cohort wins over it, and the server writes it into the
// specification whatever the browser sent, so the English question names what a run would use.
//
// Self-test: node routes-templates.js --selftest
const { compile } = require('./tpl-compile');
const { english } = require('./tpl-english');
const cohorts = require('./cohort-store');

const DEFINITIONS = [...require('./tpl-catalog-people')];
const byId = new Map(DEFINITIONS.map(d => [d.id, d]));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

const summary = d => ({ id: d.id, version: d.version, title: d.title, category: d.category, description: d.description });
// Only data goes out: never the sql function
const detail = d => ({ ...summary(d), unit: d.unit, grain: d.grain, population: d.population || ['all'], params: d.params });

function find(id) {
  const d = byId.get(String(id));
  if (!d) throw bad('Unknown template.', 404);
  return d;
}

function withCohort(spec, cohort) {
  if (!isObject(spec) || (spec.scope !== undefined && spec.scope !== null && !isObject(spec.scope))) return spec;   // validation reports it
  const scope = { ...spec.scope };
  delete scope.cohort;
  if (cohort) { scope.batch_id = cohort.population_scope; scope.cohort = { id: String(cohort.id), name: cohort.name }; }
  return { ...spec, scope };
}

function preview(input, cohort) {
  if (!isObject(input)) throw bad('Send a specification as { "spec": { ... } }.');
  const def = find(input.template_id);
  const r = compile(withCohort(input, cohort), def);
  if (!r.ok) return { english: null, sql: null, values: [], warnings: [], errors: r.errors };
  return { english: english(r.spec, def), sql: r.sql, values: r.values, mode: r.mode, drilldown: r.drilldown, spec: r.spec, spec_hash: r.spec_hash, warnings: r.warnings, errors: [] };
}

function register(app) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await work(req)) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  route('get', '/api/templates', 'Listing templates', () => ({ templates: DEFINITIONS.map(summary) }));
  route('get', '/api/templates/:id', 'Reading a template', req => ({ template: detail(find(req.params.id)) }));
  route('post', '/api/templates/preview', 'Template preview', async req => preview(req.body && req.body.spec, await cohorts.active()));
}

module.exports = { register, preview, DEFINITIONS };

module.exports.selftest = () => {
  const assert = require('assert');
  assert.strictEqual(byId.size, DEFINITIONS.length);
  for (const d of DEFINITIONS) {
    // every choice must show in the English question
    for (const k of Object.keys(d.params)) assert.ok(d.english.includes(/^age_/.test(k) ? '{age}' : `{${k}}`), d.id + ' ' + k);
    assert.ok(!('sql' in detail(d)));
    const plain = preview({ spec_version: '1.0', template_id: d.id, template_version: d.version });
    assert.ok(plain.errors.length === 0 && plain.english && plain.sql && plain.drilldown, d.id + ' ' + JSON.stringify(plain.errors));
  }
  const spec = { spec_version: '1.0', template_id: 'patient-count', template_version: 1, parameters: { gender: ['female'], age_min: 30, age_max: 70 }, scope: { batch_id: 'batch:a', cohort: { id: '9', name: 'Forged' } } };
  const p = preview(spec, null);
  assert.strictEqual(p.english, 'How many patients are there, recorded as female, aged 30–70? Counted in patients. Population: a.');
  assert.deepStrictEqual(p.values, [['female'], 30, 70]);
  assert.ok(preview(spec, { id: 2, name: 'Adults', population_scope: 'group:g' }).english.endsWith('Cohort: Adults.'));
  assert.strictEqual(preview({ ...spec, parameters: { sql: 'x' } }).sql, null);
  assert.strictEqual(preview({ ...spec, scope: 'x' }).errors[0].path, 'scope');
  assert.throws(() => preview({ template_id: '__proto__' }), e => e.status === 404);
  assert.throws(() => preview(undefined), e => e.status === 400);
  console.log('routes-templates.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
