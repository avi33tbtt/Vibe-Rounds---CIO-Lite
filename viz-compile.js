'use strict';
// A visualization specification -> the analytics definition that gets the data, the specification for it, and the
// figure specification the browser draws from the result (PLAN.md "Visualization templates"). No SQL is written here:
// every run goes through tpl-compile.js and the same read-only path as analytics templates.
//
// Self-test: node viz-compile.js --selftest
const CHARTS = ['bar', 'line', 'pie', 'donut', 'kpi'];
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// analytics: Map of id -> analytics definition. -> { viz, base } where base is what runs, with the parameters a person may set
function resolve(viz, analytics) {
  const m = viz.mapping || {};
  if (!CHARTS.includes(m.chart) || !Array.isArray(m.values) || !m.values.length) throw new Error(viz.id + ': bad mapping');
  if (!viz.source) return { viz, base: { population: ['all', 'diagnosis'], ...viz } };
  const src = analytics.get(viz.source.template);
  if (!src) throw new Error(viz.id + ': unknown analytics template ' + viz.source.template);
  const fixed = viz.source.parameters || {};
  const params = Object.fromEntries(Object.entries(src.params).filter(([k]) => !Object.hasOwn(fixed, k)));
  return { viz, base: src, params };
}

// The visualization definition as the library shows it: the source's needs and notes, under its own name
function shown({ viz, base, params }) {
  return { ...base, id: viz.id, version: viz.version, title: viz.title, category: viz.category, description: viz.description || base.description, params: params || base.params };
}

// The browser's specification -> the one the analytics compiler takes
function inner(input, { viz, base }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw bad('Send a specification as { "spec": { ... } }.');
  if (input.template_version !== viz.version) throw bad('This template has changed: reload the page.');
  const given = input.parameters || {}, fixed = (viz.source && viz.source.parameters) || {};
  if (typeof given !== 'object' || Array.isArray(given)) throw bad('parameters must be an object.');
  const clash = Object.keys(given).find(k => Object.hasOwn(fixed, k));
  if (clash) throw bad('parameters.' + clash + ': this template fixes this value.');
  return { ...input, template_id: base.id, template_version: base.version, parameters: { ...given, ...fixed } };
}

const figureSpec = ({ mapping }) => ({ type: mapping.chart, labels: mapping.labels || [], values: mapping.values, horizontal: !!mapping.horizontal, valueTitle: mapping.values.join(', ') });

module.exports = { resolve, shown, inner, figureSpec, CHARTS };

if (require.main === module && process.argv.includes('--selftest')) {
  const assert = require('assert');
  const src = { id: 'a', version: 3, title: 'A', category: 'c', description: 'd', params: { top: {}, gender: {} } };
  const viz = { id: 'viz-a', version: 1, title: 'V', category: 'C', source: { template: 'a', parameters: { top: 5 } }, mapping: { chart: 'bar', labels: ['x'], values: ['n'] } };
  const r = resolve(viz, new Map([['a', src]]));
  assert.deepStrictEqual(Object.keys(shown(r).params), ['gender']);
  assert.strictEqual(shown(r).title, 'V');
  const spec = inner({ template_id: 'viz-a', template_version: 1, parameters: { gender: ['male'] } }, r);
  assert.deepStrictEqual([spec.template_id, spec.template_version, spec.parameters], ['a', 3, { gender: ['male'], top: 5 }]);
  assert.throws(() => inner({ template_version: 1, parameters: { top: 99 } }, r), /fixes/);
  assert.throws(() => inner({ template_version: 2 }, r), /changed/);
  assert.throws(() => resolve({ ...viz, source: { template: 'zz' } }, new Map()));
  assert.throws(() => resolve({ ...viz, mapping: { chart: 'x', values: ['n'] } }, new Map()));
  assert.strictEqual(figureSpec(viz).type, 'bar');
  console.log('viz-compile self-test passed');
}
