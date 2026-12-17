'use strict';
// CioChart: the only place that draws with Plotly (PLAN.md "Visualization templates"). Plotly is loaded on first use.
//
//   CioChart.draw(element, spec)      draws the chart, with the Vibe Rounds label inside the figure
//   spec = { type: 'bar' | 'line' | 'pie' | 'donut' | 'kpi', labels: [], series: [{ name, values: [] }], horizontal, valueTitle }
//
// Self-test: node public/viz-chart.js --selftest
(function (root) {
  const BRAND = 'Vibe Rounds';
  const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const ACCENT = '#0d6b50', NEGATIVE = '#b42318', MUTED = '#66747d', MAX_LABEL = 36;
  const CONFIG = { displaylogo: false, responsive: true, showSendToCloud: false, modeBarButtonsToRemove: ['lasso2d', 'select2d'] };

  // Plotly reads some HTML tags in chart text, so data strings are escaped
  const safe = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const short = s => { const t = String(s == null ? '' : s); return t.length > MAX_LABEL ? t.slice(0, MAX_LABEL - 1) + '…' : t; };

  // Category positions must be unique, or Plotly adds two rows with the same text together
  function unique(labels) {
    const seen = new Set();
    return labels.map(l => { let t = safe(short(l)); while (seen.has(t)) t += '\u200b'; seen.add(t); return t; });
  }

  // The Vibe Rounds label is part of the figure, so it is also in the PNG button and the HTML download.
  // It sits at a fixed distance under the plot area, inside a bottom margin that is made large enough for it.
  function withBrand(figure) {
    const layout = figure.layout, margin = layout.margin;
    layout.annotations = [...(layout.annotations || []), { text: BRAND, xref: 'paper', yref: 'paper', x: 1, y: 0, xanchor: 'right', yanchor: 'bottom',
      yshift: -(margin.b - 4), showarrow: false, font: { size: 12, color: MUTED } }];
    return figure;
  }

  function build(spec) {
    const series = spec.series.map(s => ({ name: safe(s.name), values: s.values }));
    const layout = { font: { family: '"IBM Plex Sans", system-ui, sans-serif', size: 12, color: '#18232b' }, paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff',
      margin: { l: 56, r: 24, t: 36, b: 56 }, height: 360, showlegend: series.length > 1, legend: { orientation: 'h', x: 0, y: 1, yanchor: 'bottom' }, colorway: COLORS };
    let data;
    if (spec.type === 'kpi') {
      data = [{ type: 'indicator', mode: 'number', value: series[0].values[0], title: { text: series[0].name } }];
      Object.assign(layout, { height: 220, showlegend: false });
    } else if (spec.type === 'pie' || spec.type === 'donut') {
      data = [{ type: 'pie', labels: unique(spec.labels), values: series[0].values, hole: spec.type === 'donut' ? 0.55 : 0, sort: false,
        textinfo: 'percent', marker: { line: { color: '#ffffff', width: 2 } } }];
      layout.showlegend = true;
    } else if (spec.type === 'bar' || spec.type === 'line') {
      const names = unique(spec.labels), full = spec.labels.map(safe), flat = spec.type === 'bar' && !!spec.horizontal;
      data = series.map((s, i) => {
        const color = series.length > 1 ? COLORS[i % COLORS.length] : ACCENT;
        const t = { name: s.name, customdata: full, hovertemplate: '%{customdata}: %{' + (flat ? 'x' : 'y') + '}<extra>' + (series.length > 1 ? s.name : '') + '</extra>' };
        if (spec.type === 'line') return Object.assign(t, { type: 'scatter', mode: 'lines+markers', x: names, y: s.values, line: { width: 2, color }, marker: { size: 8, color } });
        const marker = { color: series.length > 1 ? color : s.values.map(v => (v < 0 ? NEGATIVE : ACCENT)) };
        return Object.assign(t, { type: 'bar', orientation: flat ? 'h' : 'v', x: flat ? s.values : names, y: flat ? names : s.values, marker });
      });
      const category = { type: 'category', automargin: flat }, value = { title: { text: safe(spec.valueTitle || '') }, automargin: true, zeroline: true, gridcolor: '#e1e6e9' };
      if (flat) {
        Object.assign(layout, { xaxis: value, yaxis: Object.assign(category, { autorange: 'reversed' }), height: Math.max(220, 24 * names.length * Math.max(1, series.length) + 110) });
        layout.margin.b = 72;
      } else {
        Object.assign(layout, { xaxis: Object.assign(category, { tickangle: -35 }), yaxis: value, height: 440 });
        layout.margin.b = 150;   // room for slanted names above the Vibe Rounds label
      }
    } else throw new Error('Unknown chart type: ' + spec.type);
    return withBrand({ data, layout });
  }

  // ---- Download as HTML: one self-contained file with the library, the figure and what the figure means ----
  const escapeHtml = s => safe(s).replace(/"/g, '&quot;');
  // Inside <script> only '<' can end the block early
  const scriptJson = v => JSON.stringify(v).replace(/</g, '\\u003c');

  // context = { title, question, facts: [], notes: [] }. library = the text of /vendor/plotly.js
  function page(spec, context, library) {
    const figure = build(spec), list = items => (items && items.length ? '<ul>' + items.map(i => '<li>' + escapeHtml(i) + '</li>').join('') + '</ul>' : '');
    return ['<!doctype html>', '<html lang="en"><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      // the file may not load or send anything
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:">',
      '<title>' + escapeHtml(context.title) + ' · ' + BRAND + '</title>',
      '<style>body{font:14px/1.55 system-ui,sans-serif;color:#18232b;background:#fff;max-width:1100px;margin:0 auto;padding:24px}h1{font-size:20px;margin:0 0 4px}ul{color:#66747d;font-size:12.5px;padding-left:18px}.brand{color:#0d6b50;font-weight:600}</style>',
      '</head><body>',
      '<p class="brand">' + BRAND + '</p>',
      '<h1>' + escapeHtml(context.title) + '</h1>',
      context.question ? '<p>' + escapeHtml(context.question) + '</p>' : '',
      list(context.facts), '<div id="chart"></div>', list(context.notes),
      '<p><strong>Prototype only, not for clinical use.</strong></p>',
      '<script>' + library.replace(/<\/script/gi, '<\\/script') + '</script>',
      '<script>var f=' + scriptJson(figure) + ';Plotly.newPlot("chart",f.data,f.layout,' + scriptJson(CONFIG) + ');</script>',
      '</body></html>'].join('\n');
  }

  const fileName = title => 'vibe-rounds-' + (String(title).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'chart') + '.html';

  // A visualization template's figure specification (from the server) applied to the rows of a run
  function fromRows(figure, columns, rows) {
    const values = figure.values.filter(c => columns.includes(c)), labels = figure.labels.filter(c => columns.includes(c));
    if (!values.length) return null;
    return { type: figure.type, horizontal: !!figure.horizontal, valueTitle: figure.valueTitle,
      labels: rows.map(r => labels.map(c => (r[c] === null || r[c] === undefined ? 'unknown' : String(r[c]))).join(' · ')),
      series: values.map(c => ({ name: c, values: rows.map(r => Number(r[c]) || 0) })) };
  }

  const api = { build, fromRows, withBrand, page, fileName, safe, CONFIG, BRAND };

  if (typeof document !== 'undefined') {
    let loading = null;
    api.load = () => loading || (loading = new Promise((resolve, reject) => {
      if (root.Plotly) return resolve(root.Plotly);
      const s = document.createElement('script');
      s.src = '/vendor/plotly.js';
      s.onload = () => resolve(root.Plotly);
      s.onerror = () => { loading = null; s.remove(); reject(new Error('The chart library could not be loaded.')); };
      document.head.append(s);
    }));

    // A chart is drawn when it first comes near the screen (a saved session can hold hundreds), and again on each new spec
    const state = new WeakMap();
    const render = async el => {
      const st = state.get(el);
      if (!st || !st.seen) return;
      try {
        const Plotly = await api.load();
        if (state.get(el) !== st) return;
        const figure = build(st.spec);
        await Plotly.react(el, figure.data, figure.layout, CONFIG);
      } catch (e) { el.textContent = 'Could not draw the chart: ' + e.message; }
    };
    const watch = new IntersectionObserver(entries => entries.forEach(x => {
      const st = state.get(x.target);
      if (x.isIntersecting && st && !st.seen) { st.seen = true; render(x.target); }
    }), { rootMargin: '300px' });
    // A chart drawn while hidden has the wrong width until it is resized
    const resize = new ResizeObserver(entries => entries.forEach(x => { if (root.Plotly && x.target.data && x.contentRect.width) root.Plotly.Plots.resize(x.target); }));

    api.draw = (el, spec) => {
      const seen = !!(state.get(el) || {}).seen;
      state.set(el, { spec, seen });
      if (seen) return render(el);
      watch.observe(el); resize.observe(el);
    };
    let source = null;
    const library = () => source || (source = fetch('/vendor/plotly.js').then(r => {
      // a signed-out request is answered with 401, never with the script
      if (!r.ok) throw new Error('The chart library could not be read. Sign in again and retry.');
      return r.text();
    }).catch(e => { source = null; throw e; }));
    api.download = async (spec, context) => {
      const url = URL.createObjectURL(new Blob([page(spec, context, await library())], { type: 'text/html;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url; a.download = fileName(context.title);
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    api.destroy = el => {
      watch.unobserve(el); resize.unobserve(el); state.delete(el);
      if (root.Plotly && el.data) root.Plotly.purge(el);
    };
  }

  root.CioChart = api;
  if (typeof module !== 'undefined') module.exports = api;

  if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module && process.argv.includes('--selftest')) {
    const assert = require('assert');
    const spec = type => ({ type, labels: ['a', 'a', '<a href="x">b</a>'], series: [{ name: 'patients', values: [3, -1, 2] }], horizontal: true });
    for (const type of ['bar', 'line', 'pie', 'donut', 'kpi']) assert.strictEqual(build(spec(type)).layout.annotations.filter(a => a.text === BRAND).length, 1, type);
    const bar = build(spec('bar'));
    assert.strictEqual(new Set(bar.data[0].y).size, 3, 'equal names stay separate rows');
    assert.ok(!JSON.stringify(bar).includes('<a '));
    assert.deepStrictEqual(bar.data[0].marker.color, [ACCENT, NEGATIVE, ACCENT]);
    assert.throws(() => build(spec('nope')));
    const evil = '</script><a href="x">';
    const html = page({ type: 'bar', labels: [evil], series: [{ name: evil, values: [1] }] }, { title: evil, question: evil, facts: [evil], notes: [evil] }, 'var s="</script>";');
    assert.strictEqual(html.match(/<\/script>/g).length, 2, 'only the two real script ends');
    assert.ok(!html.includes('<a href') && html.includes(BRAND) && html.includes('not for clinical use'));
    const made = api.fromRows({ type: 'donut', labels: ['g'], values: ['n'] }, ['g', 'n'], [{ g: null, n: '4' }]);
    assert.deepStrictEqual([made.labels, made.series[0].values], [['unknown'], [4]]);
    assert.strictEqual(api.fromRows({ type: 'bar', labels: [], values: ['zz'] }, ['n'], []), null);
    console.log('viz-chart self-test passed');
  }
})(typeof window !== 'undefined' ? window : globalThis);
