'use strict';
// Visualization templates (PLAN.md "Visualization templates"). The browser sends a specification, never SQL.
//   GET  /api/viz/templates?batchId=   catalog with status per template
//   GET  /api/viz/templates/:id        definition and parameter schema
//   POST /api/viz/preview              { spec } -> English question, SQL, warnings. Runs nothing
//   POST /api/viz/run                  { spec, drilldown? } -> the run result plus figure_spec
//
// Self-test: node routes-viz.js --selftest
const T = require('./routes-templates');
const V = require('./viz-compile');
const options = require('./tpl-options');
const cohorts = require('./cohort-store');
const { load: loadRanges } = require('./routes-ranges');

const CATALOG = [...require('./viz-catalog-people'), ...require('./viz-catalog-diagnoses'), ...require('./viz-catalog-tests'), ...require('./viz-catalog-medications'), ...require('./viz-catalog-care'), ...require('./viz-catalog-patient'), ...require('./viz-catalog-patient-views'), ...require('./viz-catalog-comparison'), ...require('./viz-catalog-trends'), ...require('./viz-catalog-intervals'), ...require('./viz-catalog-relations'), ...require('./viz-catalog-correlations')];
const analytics = new Map(T.DEFINITIONS.map(d => [d.id, d]));
const byId = new Map(CATALOG.map(v => [v.id, V.resolve(v, analytics)]));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

function find(id) {
  const r = byId.get(String(id));
  if (!r) throw bad('Unknown template.', 404);
  return r;
}
const card = r => T.card(V.shown(r));
const detail = r => { const d = V.shown(r); return { ...T.card(d), unit: d.unit, grain: d.grain, population: d.population || ['all'], params: d.params, figure_spec: V.figureSpec(r.viz) }; };

// What the browser gets back names the visualization template, not the analytics one behind it
const asViz = (spec, r) => spec && { ...spec, template_id: r.viz.id, template_version: r.viz.version,
  parameters: Object.fromEntries(Object.entries(spec.parameters).filter(([k]) => !Object.hasOwn((r.viz.source && r.viz.source.parameters) || {}, k))) };

function preview(input, cohort, ranges) {
  const r = find(input && input.template_id);
  if (r.viz.unavailable) throw bad(r.viz.unavailable);
  const out = T.preview(V.inner(input, r), cohort, ranges, r.base);
  return { ...out, spec: asViz(out.spec, r) };
}

async function run(getPool, body, cohort, ranges) {
  const b = body || {}, r = find(b.spec && b.spec.template_id);
  if (r.viz.unavailable) throw bad(r.viz.unavailable);
  const out = await T.run(getPool, { ...b, spec: V.inner(b.spec, r) }, cohort, ranges, r.base);
  return { ...out, title: r.viz.title, spec: asViz(out.spec, r), figure_spec: V.figureSpec(r.viz), ...(r.base.params.patient ? { patient_level: true } : {}) };
}

async function catalog(getPool, batchId, cohort) {
  let caps = null, why = null;
  try { caps = await T.readOnly(getPool, db => options.capabilities(db, batchId, cohort)); }
  catch (e) { if (!e.status) throw e; why = e.message; }
  return [...byId.values()].map(r => ({ ...card(r), ...(r.viz.unavailable ? { status: 'unavailable', reasons: [r.viz.unavailable] } : caps ? options.status(r.base, caps) : { status: 'unavailable', reasons: [why] }) }));
}

function register(app, getPool, appPool) {
  const ranges = () => loadRanges(appPool);
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await work(req)) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  route('get', '/api/viz/templates', 'Listing visualization templates', async req => ({ templates: await catalog(getPool, String(req.query.batchId || ''), await cohorts.active()) }));
  route('get', '/api/viz/templates/:id', 'Reading a visualization template', req => ({ template: detail(find(req.params.id)) }));
  route('post', '/api/viz/preview', 'Visualization preview', async req => preview(req.body && req.body.spec, await cohorts.active(), await ranges()));
  route('post', '/api/viz/run', 'Running the visualization', async req => run(getPool, req.body, await cohorts.active(), await ranges()));
}

module.exports = { register, run, preview, catalog, CATALOG };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  assert.strictEqual(byId.size, CATALOG.length, 'ids are unique');
  for (const r of byId.values()) {
    if (r.viz.unavailable) { assert.throws(() => preview({ template_id: r.viz.id })); continue; }
    const p = preview({ spec_version: '1.0', template_id: r.viz.id, template_version: r.viz.version, parameters: r.base.example || {} });
    assert.ok(p.errors.length === 0 && p.sql && p.english, r.viz.id + ' ' + JSON.stringify(p.errors));
    assert.strictEqual(p.spec.template_id, r.viz.id);
    assert.ok(!('sql' in detail(r)) && card(r).question.length >= 0);
  }
  assert.throws(() => preview({ template_id: '__proto__' }), e => e.status === 404);
  console.log('routes-viz self-test passed');
}
