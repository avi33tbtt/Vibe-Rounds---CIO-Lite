'use strict';
// A visualization specification -> the analytics definition that gets the data, the specification for it, and the
// figure specification the browser draws from the result (PLAN.md "Visualization templates"). No SQL is written here:
// every run goes through tpl-compile.js and the same read-only path as analytics templates.
//
// Self-test: node viz-compile.js --selftest
const CHARTS = ['bar', 'line', 'pie', 'donut', 'kpi', 'histogram', 'box', 'treemap', 'heatmap', 'pyramid', 'kpibar', 'range', 'area', 'scatter', 'bullet', 'multiples', 'network', 'timeline', 'sankey', 'events', 'waterfall', 'radar', 'overlay', 'dot', 'venn', 'parallel', 'bipartite', 'upset', 'correlation', 'scattermatrix'];
// value columns a chart reads, where the number is fixed: histogram = from, to, count; box = min, q1, median, q3, max
const VALUES = { histogram: 3, box: 5, treemap: 1, heatmap: 1, pyramid: 2, kpibar: 1, range: 3, scatter: 2, bullet: 3, multiples: 1, network: 1, timeline: 2, sankey: 1, events: 1, waterfall: 1, bipartite: 1, upset: 1, correlation: 1, scattermatrix: 1, radar: 1 };
// charts that join two named things: labels = [first, second]
const PAIRED = ['network', 'sankey', 'bipartite', 'upset'];
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// analytics: Map of id -> analytics definition. -> { viz, base } where base is what runs, with the parameters a person may set
function resolve(viz, analytics) {
  const m = viz.mapping || {};
  if (!CHARTS.includes(m.chart) || !Array.isArray(m.values) || !m.values.length) throw new Error(viz.id + ': bad mapping');
  const need = VALUES[m.chart] || (m.group ? 1 : 0);
  if (need && m.values.length !== need) throw new Error(viz.id + ': this chart takes ' + need + ' value column(s)');
  if ((['heatmap', 'multiples', 'correlation', 'scattermatrix'].includes(m.chart)) && !m.group) throw new Error(viz.id + ': a heatmap needs a group column');
  if (PAIRED.includes(m.chart) && (m.labels || []).length !== 2) throw new Error(viz.id + ': this chart takes two label columns');
  if (m.chart === 'events' && (m.labels || []).length !== 2) throw new Error(viz.id + ': this chart takes a lane and a name column');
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

const figureSpec = ({ mapping }) => ({ type: mapping.chart, labels: mapping.labels || [], values: mapping.values, horizontal: !!mapping.horizontal, valueTitle: mapping.valueTitle || mapping.values.join(', '),
  ...(mapping.group ? { group: mapping.group } : {}), ...(mapping.stacked ? { stacked: true } : {}) });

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
  assert.throws(() => resolve({ ...viz, mapping: { chart: 'sankey', labels: ['a'], values: ['n'] } }, new Map([['a', src]])), /two label/);
  assert.throws(() => resolve({ ...viz, mapping: { chart: 'timeline', labels: ['a'], values: ['n'] } }, new Map([['a', src]])), /2 value/);
  assert.throws(() => resolve({ ...viz, mapping: { chart: 'box', values: ['n'] } }, new Map([['a', src]])), /5 value/);
  assert.throws(() => resolve({ ...viz, mapping: { chart: 'heatmap', values: ['n'] } }, new Map([['a', src]])), /group/);
  assert.deepStrictEqual(figureSpec({ mapping: { chart: 'bar', values: ['n'], group: 'g', stacked: true } }).group, 'g');
  console.log('viz-compile self-test passed');
}
