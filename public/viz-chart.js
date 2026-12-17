'use strict';
// CioChart: the only place that draws with Plotly (PLAN.md "Visualization templates"). Plotly is loaded on first use.
//
//   CioChart.draw(element, spec)      draws the chart, with the Vibe Rounds label inside the figure
//   spec = { type: 'bar' | 'line' | 'pie' | 'donut' | 'kpi', labels: [], series: [{ name, values: [] }], horizontal, stacked, valueTitle }
//          { type: 'histogram', bins: [{ from, to, count }], valueTitle, axisTitle }     bins are counted in SQL
//          { type: 'box', boxes: [{ name, min, q1, median, q3, max }], valueTitle }      quartiles come from SQL
//          { type: 'treemap', items: [{ name, parent, value }] }
//          { type: 'heatmap', x: [], y: [], z: [[number or null]], valueTitle }          null = no record, left blank
//          { type: 'network', nodes: [{ name, weight }], edges: [{ a, b, value }] }       a and b are positions in nodes
//          { type: 'timeline', points: [{ name, start, end }] }                           dates as YYYY-MM-DD
//          { type: 'sankey', left: [], right: [], links: [{ from, to, value }] }           from and to are positions in left and right
//          { type: 'bipartite', left: [], right: [], links: [{ from, to, value }] }        two columns of dots joined by lines
//          { type: 'correlation', x: [], y: [], z: [[-1 to 1 or null]], valueTitle }          a heatmap on a fixed −1 to 1 scale
//          { type: 'scattermatrix', dims: [names], points: [[value or null for each name]] }  every pair of names plotted against each other
//          { type: 'upset', sets: [], combos: [{ members: [position in sets], value }] }   bars of combination sizes over a dot matrix
//
// Self-test: node public/viz-chart.js --selftest
(function (root) {
  const BRAND = 'Vibe Rounds';
  const COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
  const ACCENT = '#0d6b50', NEGATIVE = '#b42318', MUTED = '#66747d', MAX_LABEL = 36;
  // one hue, light to dark, for amounts
  const SEQUENTIAL = [[0, '#cce3fd'], [0.5, '#519ced'], [1, '#0e3d7e']];
  // blue below zero, white at zero, orange above
  const DIVERGING = [[0, '#257de0'], [0.5, '#ffffff'], [1, '#f47230']];
  const STEPS = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1'];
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
    const series = (spec.series || []).map(s => ({ name: safe(s.name), values: s.values }));
    const layout = { font: { family: '"IBM Plex Sans", system-ui, sans-serif', size: 12, color: '#18232b' }, paper_bgcolor: '#ffffff', plot_bgcolor: '#ffffff',
      margin: { l: 56, r: 24, t: 36, b: 56 }, height: 360, showlegend: series.length > 1 || !!spec.stacked, legend: { orientation: 'h', x: 0, y: 1, yanchor: 'bottom', traceorder: 'normal' }, colorway: COLORS };
    let data;
    if (spec.type === 'kpi') {
      // one card per series, three to a row
      const cols = Math.min(3, series.length), rows = Math.ceil(series.length / cols);
      data = series.map((s, i) => ({ type: 'indicator', mode: 'number', value: s.values[0], title: { text: s.name.replace(/_/g, ' '), font: { size: 13 } },
        number: { font: { size: series.length > 1 ? 36 : 72 } }, ...(series.length > 1 ? { domain: { row: Math.floor(i / cols), column: i % cols } } : {}) }));
      Object.assign(layout, { height: 90 + 130 * rows, showlegend: false }, series.length > 1 ? { grid: { rows, columns: cols, pattern: 'independent' } } : {});
    } else if (spec.type === 'kpibar') {
      // the first row (the largest) as a headline number, every row as a bar under it
      const names = unique(spec.labels);
      data = [{ type: 'indicator', mode: 'number', value: series[0].values[0], number: { suffix: '%', font: { size: 36 } },
        title: { text: names[0] || '', font: { size: 13 } }, domain: { x: [0, 1], y: [0.82, 1] } },
      { type: 'bar', orientation: 'h', x: series[0].values, y: names, marker: { color: ACCENT }, hovertemplate: '%{y}: %{x}%<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: 24 * names.length + 300, xaxis: { title: { text: safe(spec.valueTitle || '') }, gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', autorange: 'reversed', automargin: true, domain: [0, 0.7] } });
      layout.margin.b = 92;
    } else if (spec.type === 'area') {
      const names = unique(spec.labels);
      data = series.map((s, i) => ({ type: 'scatter', mode: 'lines', name: s.name, x: names, y: series.length > 1 ? s.values.map(v => v || 0) : s.values,
        ...(series.length > 1 ? { stackgroup: 'all' } : { fill: 'tozeroy' }), line: { width: 2, color: series.length > 1 ? COLORS[i % COLORS.length] : ACCENT } }));
      Object.assign(layout, { height: 440, xaxis: { type: 'category', tickangle: -35, nticks: 16 }, yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, rangemode: 'tozero', gridcolor: '#e1e6e9' } });
      layout.margin.b = 150;
    } else if (spec.type === 'range') {
      // a line from the lowest to the highest with a marker at the middle value
      const p = spec.points;
      data = [{ type: 'scatter', mode: 'markers', x: unique(p.map(i => i.name)), y: p.map(i => i.mid), marker: { size: 10, color: ACCENT },
        error_y: { type: 'data', symmetric: false, array: p.map(i => i.high - i.mid), arrayminus: p.map(i => i.mid - i.low), color: ACCENT, thickness: 3, width: 8 },
        customdata: p.map(i => [i.low, i.high]), hovertemplate: '%{x}: %{y} (%{customdata[0]} to %{customdata[1]})<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: 440, xaxis: { type: 'category', tickangle: -35 }, yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 150;
    } else if (spec.type === 'scatter') {
      data = [{ type: 'scatter', mode: 'markers', x: spec.points.map(p => p.x), y: spec.points.map(p => p.y), marker: { size: 6, color: ACCENT, opacity: 0.5 }, hovertemplate: '%{x}, %{y}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: 440, xaxis: { title: { text: safe(spec.xTitle || '') }, gridcolor: '#e1e6e9' },
        yaxis: { title: { text: safe(spec.yTitle || '') }, automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 92;
    } else if (spec.type === 'bullet') {
      // the reference range as a band, the value as a marker; a missing limit leaves the band open to the other end of the data
      const p = spec.points, names = unique(p.map(i => i.name));
      const all = p.flatMap(i => [i.value, i.low, i.high]).filter(v => v !== null), top = Math.max(...all, 0) * 1.1, bottom = Math.min(...all, 0);
      const banded = p.map(i => i.low !== null || i.high !== null);
      data = [{ type: 'bar', orientation: 'h', name: 'reference range', y: names, base: p.map((i, n) => (banded[n] ? (i.low === null ? bottom : i.low) : 0)),
        x: p.map((i, n) => (banded[n] ? (i.high === null ? top : i.high) - (i.low === null ? bottom : i.low) : null)), marker: { color: '#cfe8dd' }, hoverinfo: 'skip' },
      { type: 'scatter', mode: 'markers', name: 'median', y: names, x: p.map(i => i.value), marker: { size: 16, symbol: 'diamond', color: ACCENT },
        customdata: p.map(i => safe((i.low === null ? '–' : i.low) + ' to ' + (i.high === null ? '–' : i.high))), hovertemplate: '%{y}: %{x} (range %{customdata})<extra></extra>' }];
      Object.assign(layout, { showlegend: true, height: Math.max(240, 60 * names.length + 140), xaxis: { title: { text: safe(spec.valueTitle || '') }, range: [bottom, top], gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', autorange: 'reversed', automargin: true } });
      layout.margin.b = 92;
    } else if (spec.type === 'multiples') {
      // one small chart per series, each with its own scale
      const names = unique(spec.labels), cols = Math.min(2, series.length), rows = Math.ceil(series.length / cols), axis = i => (i ? i + 1 : '');
      data = series.map((s, i) => ({ type: 'scatter', mode: 'lines+markers', connectgaps: true, name: s.name, x: names, y: s.values, xaxis: 'x' + axis(i), yaxis: 'y' + axis(i), line: { color: ACCENT, width: 2 } }));
      Object.assign(layout, { showlegend: false, height: 220 * rows + 80, grid: { rows, columns: cols, pattern: 'independent', ygap: 0.55, xgap: 0.18 },
        annotations: series.map((s, i) => ({ text: short(s.name), showarrow: false, xref: 'x' + axis(i) + ' domain', yref: 'y' + axis(i) + ' domain', x: 0, y: 1.05, xanchor: 'left', yanchor: 'bottom' })) });
      series.forEach((s, i) => { layout['xaxis' + axis(i)] = { type: 'category', nticks: 8 }; layout['yaxis' + axis(i)] = { automargin: true, gridcolor: '#e1e6e9' }; });
      layout.margin.b = 92;
    } else if (spec.type === 'network') {
      // nodes on a circle, one line for each pair; a thicker line means more patients with both
      const n = spec.nodes, top = Math.max(1, ...spec.edges.map(e => e.value)), heavy = Math.max(1, ...n.map(i => i.weight));
      const at = n.map((_, i) => { const a = 2 * Math.PI * i / n.length - Math.PI / 2; return { x: Math.cos(a), y: Math.sin(a) }; });
      data = spec.edges.map(e => ({ type: 'scatter', mode: 'lines', x: [at[e.a].x, at[e.b].x], y: [at[e.a].y, at[e.b].y], hoverinfo: 'skip', showlegend: false,
        line: { width: 1 + 7 * e.value / top, color: 'rgba(37,125,224,0.45)' } }));
      data.push({ type: 'scatter', mode: 'markers+text', x: at.map(p => p.x), y: at.map(p => p.y), text: n.map(i => safe(short(i.name))),
        textposition: at.map(p => (p.x >= 0 ? 'middle right' : 'middle left')), showlegend: false, marker: { size: n.map(i => 10 + 16 * i.weight / heavy), color: ACCENT },
        customdata: n.map(i => [safe(i.name), i.weight]), hovertemplate: '%{customdata[0]}: %{customdata[1]}<extra></extra>' });
      Object.assign(layout, { showlegend: false, height: 560, xaxis: { visible: false, range: [-2.3, 2.3] }, yaxis: { visible: false, range: [-1.35, 1.35] } });
      layout.margin.b = 92;
    } else if (spec.type === 'timeline') {
      // one bar for each name, from its first to its latest date (at least one day wide)
      const p = spec.points, names = unique(p.map(i => i.name)), DAY = 86400000;
      data = [{ type: 'bar', orientation: 'h', y: names, base: p.map(i => i.start), x: p.map(i => Math.max(DAY, Date.parse(i.end) - Date.parse(i.start) + DAY)),
        marker: { color: ACCENT }, customdata: p.map(i => [safe(i.name), i.start, i.end]), hovertemplate: '%{customdata[0]}: %{customdata[1]} to %{customdata[2]}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(260, 26 * names.length + 160), xaxis: { type: 'date', gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', autorange: 'reversed', automargin: true } });
      layout.margin.b = 92;
    } else if (spec.type === 'waterfall') {
      // the first value, then each change from the one before
      const names = unique(spec.labels);
      data = [{ type: 'waterfall', x: names, y: series[0].values, measure: names.map((_, i) => (i ? 'relative' : 'absolute')),
        increasing: { marker: { color: COLORS[1] } }, decreasing: { marker: { color: COLORS[0] } }, totals: { marker: { color: ACCENT } }, hovertemplate: '%{x}: %{y}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: 440, xaxis: { type: 'category', tickangle: -35 }, yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 150;
    } else if (spec.type === 'radar') {
      // one spoke for each name, all on the same 0 to 100 scale; one outline for each series
      const names = unique(spec.labels), close = a => [...a, a[0]];
      data = series.map((s, i) => ({ type: 'scatterpolar', mode: 'lines+markers', name: s.name, fill: 'toself', opacity: series.length > 1 ? 0.7 : 1, r: close(s.values), theta: close(names),
        line: { color: series.length > 1 ? COLORS[i % COLORS.length] : ACCENT }, hovertemplate: '%{theta}: %{r}<extra></extra>' }));
      Object.assign(layout, { showlegend: series.length > 1, height: 460, polar: { radialaxis: { range: [0, 100] } } });
      layout.margin = { l: 90, r: 90, t: 48, b: 72 };
    } else if (spec.type === 'venn') {
      // two circles, not to scale; the three counts are the series, in the order first only, both, second only
      const [a, both, b] = series.map(s => s.values[0]);
      data = [{ type: 'scatter', mode: 'text', x: [-1, 0, 1], y: [0, 0, 0], text: [a, both, b].map(String), textfont: { size: 28 }, hoverinfo: 'skip' }];
      const circle = (x, color) => ({ type: 'circle', xref: 'x', yref: 'y', x0: x - 1.1, x1: x + 1.1, y0: -1.1, y1: 1.1, fillcolor: color, opacity: 0.25, line: { color, width: 2 } });
      const tag = (x, text) => ({ x, y: 1.3, text: safe(text), showarrow: false });
      Object.assign(layout, { showlegend: false, height: 380, shapes: [circle(-0.6, COLORS[0]), circle(0.6, COLORS[1])], annotations: [tag(-1, 'A only'), tag(0, 'Both'), tag(1, 'B only')],
        xaxis: { visible: false, range: [-2, 2] }, yaxis: { visible: false, range: [-1.3, 1.5], scaleanchor: 'x' } });
      layout.margin.b = 72;
    } else if (spec.type === 'parallel') {
      // parallel coordinates: one line for each series, each axis scaled from zero to its own largest value
      const names = unique(spec.labels), top = names.map((_, i) => Math.max(0, ...series.map(s => s.values[i] || 0)) || 1);
      data = series.map((s, i) => ({ type: 'scatter', mode: 'lines+markers+text', name: s.name, x: names, y: s.values.map((v, k) => (v === null ? null : v / top[k])),
        text: s.values.map(v => (v === null ? '' : String(v))), textposition: s.values.map((v, k) => (series.findIndex(o => o.values[k] === top[k]) === i ? 'top center' : 'bottom center')), customdata: s.values, line: { width: 2, color: COLORS[i % COLORS.length] },
        hovertemplate: '%{x}: %{customdata}<extra>' + s.name + '</extra>' }));
      Object.assign(layout, { showlegend: true, height: 440, xaxis: { type: 'category', showline: false, gridcolor: '#66747d' }, yaxis: { visible: false, range: [-0.05, 1.18] } });
      layout.margin.b = 92;
      layout.margin.r = 72;
    } else if (spec.type === 'overlay') {
      // histograms over shared bins, drawn on top of each other and see-through
      const names = unique(spec.labels);
      data = series.map((s, i) => ({ type: 'bar', name: s.name, x: names, y: s.values, opacity: 0.55, marker: { color: COLORS[i % COLORS.length] } }));
      Object.assign(layout, { barmode: 'overlay', bargap: 0, showlegend: true, height: 440, xaxis: { type: 'category', tickangle: -35 },
        yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, rangemode: 'tozero', gridcolor: '#e1e6e9' } });
      layout.margin.b = 150;
    } else if (spec.type === 'dot') {
      // one dot for each name on a shared value axis
      const names = unique(spec.labels);
      data = [{ type: 'scatter', mode: 'markers+text', x: series[0].values, y: names, text: series[0].values.map(v => (v === null ? '' : String(v))), textposition: 'top center',
        marker: { size: 14, color: ACCENT }, hovertemplate: '%{y}: %{x}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(240, 60 * names.length + 140), xaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', autorange: 'reversed', automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 92;
    } else if (spec.type === 'events') {
      // one dot for each event, on the line of its lane, placed by date
      const p = spec.points, lanes = distinct(p.map(i => i.lane)), names = unique(lanes);
      data = [{ type: 'scatter', mode: 'markers', x: p.map(i => i.date), y: p.map(i => names[lanes.indexOf(i.lane)]), marker: { size: 9, color: ACCENT, opacity: 0.7 },
        customdata: p.map(i => safe(i.name)), hovertemplate: '%{x|%Y-%m-%d}: %{customdata}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(260, 26 * names.length + 160), xaxis: { type: 'date', gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', categoryorder: 'array', categoryarray: names, autorange: 'reversed', automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 92;
    } else if (spec.type === 'sankey') {
      // bands from the names on the left to the names on the right; a band is as wide as its value
      const left = spec.left, right = spec.right;
      data = [{ type: 'sankey', orientation: 'h', arrangement: 'snap', node: { pad: 16, thickness: 18, label: [...left, ...right].map(l => safe(short(l))), color: [...left.map(() => COLORS[0]), ...right.map(() => COLORS[1])] },
        link: { source: spec.links.map(l => l.from), target: spec.links.map(l => left.length + l.to), value: spec.links.map(l => l.value), color: 'rgba(102,116,125,0.3)' } }];
      Object.assign(layout, { showlegend: false, height: Math.max(420, 28 * Math.max(left.length, right.length) + 160) });
      layout.margin.b = 92;
    } else if (spec.type === 'correlation') {
      // a heatmap on a fixed scale from -1 to 1, with the number in each cell; blank where there are too few patients
      const x = unique(spec.x), y = unique(spec.y);
      data = [{ type: 'heatmap', x, y, z: spec.z, zmin: -1, zmax: 1, zmid: 0, colorscale: DIVERGING, xgap: 2, ygap: 2, texttemplate: '%{z}', hoverongaps: false,
        colorbar: { title: { text: safe(spec.valueTitle || '') } }, hovertemplate: '%{y} · %{x}: %{z}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(360, 40 * y.length + 220), xaxis: { type: 'category', tickangle: -35 }, yaxis: { type: 'category', autorange: 'reversed', automargin: true } });
      layout.margin.b = 170;
    } else if (spec.type === 'scattermatrix') {
      // every pair of names plotted against each other; the diagonal and the upper half are left out
      data = [{ type: 'splom', dimensions: spec.dims.map((d, j) => ({ label: safe(short(d)), values: spec.points.map(p => p[j]) })), diagonal: { visible: false }, showupperhalf: false,
        marker: { size: 4, color: ACCENT, opacity: 0.5 }, hovertemplate: '%{xaxis.title.text}: %{x}<br>%{yaxis.title.text}: %{y}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(520, 150 * spec.dims.length + 120), dragmode: 'select' });
      layout.margin.b = 92;
    } else if (spec.type === 'bipartite') {
      // two columns of dots, one line for each pair; a thicker line means a higher value, a bigger dot more in total
      const left = spec.left, right = spec.right, rows = Math.max(left.length, right.length, 2), top = Math.max(1, ...spec.links.map(l => l.value));
      const wl = left.map(() => 0), wr = right.map(() => 0);
      spec.links.forEach(l => { wl[l.from] += l.value; wr[l.to] += l.value; });
      const heavy = Math.max(1, ...wl, ...wr);
      data = spec.links.map(l => ({ type: 'scatter', mode: 'lines', x: [0, 1], y: [l.from, l.to], hoverinfo: 'skip', showlegend: false, line: { width: 1 + 7 * l.value / top, color: 'rgba(37,125,224,0.45)' } }));
      const column = (names, weight, x, side, color) => ({ type: 'scatter', mode: 'markers+text', x: names.map(() => x), y: names.map((_, i) => i), text: names.map(n => safe(short(n))),
        textposition: side, showlegend: false, marker: { size: weight.map(w => 10 + 16 * w / heavy), color }, customdata: names.map((n, i) => [safe(n), weight[i]]), hovertemplate: '%{customdata[0]}: %{customdata[1]}<extra></extra>' });
      data.push(column(left, wl, 0, 'middle left', COLORS[0]), column(right, wr, 1, 'middle right', COLORS[1]));
      Object.assign(layout, { showlegend: false, height: Math.max(420, 30 * rows + 160), xaxis: { visible: false, range: [-1.3, 2.3] }, yaxis: { visible: false, range: [rows - 0.5, -0.5] } });
      layout.margin.b = 92;
    } else if (spec.type === 'upset') {
      // bars for the size of each combination, above a matrix of dots: a filled dot joined by a line marks the members
      const sets = spec.sets, combos = spec.combos, n = combos.length;
      const at = [], rest = [];
      combos.forEach((c, i) => sets.forEach((_, j) => (c.members.includes(j) ? at : rest).push({ i, j })));
      data = [{ type: 'bar', x: combos.map((_, i) => i), y: combos.map(c => c.value), xaxis: 'x', yaxis: 'y', marker: { color: ACCENT }, text: combos.map(c => c.value), textposition: 'outside', cliponaxis: false,
          customdata: combos.map(c => safe(c.members.map(j => sets[j]).join(' + '))), hovertemplate: '%{customdata}: %{y}<extra></extra>' },
        { type: 'scatter', mode: 'markers', x: rest.map(d => d.i), y: rest.map(d => d.j), xaxis: 'x', yaxis: 'y2', hoverinfo: 'skip', showlegend: false, marker: { size: 9, color: '#d5dbdf' } }];
      combos.forEach((c, i) => { if (c.members.length > 1) data.push({ type: 'scatter', mode: 'lines', x: [i, i], y: [Math.min(...c.members), Math.max(...c.members)], xaxis: 'x', yaxis: 'y2', hoverinfo: 'skip', showlegend: false, line: { width: 3, color: ACCENT } }); });
      data.push({ type: 'scatter', mode: 'markers', x: at.map(d => d.i), y: at.map(d => d.j), xaxis: 'x', yaxis: 'y2', hoverinfo: 'skip', showlegend: false, marker: { size: 11, color: ACCENT } });
      Object.assign(layout, { showlegend: false, height: Math.max(480, 24 * sets.length + 380), xaxis: { visible: false, range: [-0.6, n - 0.4] },
        yaxis: { domain: [0.46, 1], title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' },
        yaxis2: { domain: [0, 0.38], tickmode: 'array', tickvals: sets.map((_, j) => j), ticktext: sets.map(t => safe(short(t))), range: [sets.length - 0.5, -0.5], showgrid: false, zeroline: false, automargin: true } });
      layout.margin.b = 92;
    } else if (spec.type === 'pyramid') {
      // the first series grows to the left; the axis and the hover text show counts without the minus sign
      const names = unique(spec.labels), top = Math.max(1, ...series.flatMap(s => s.values.map(v => v || 0)));
      const unit = Math.pow(10, Math.floor(Math.log10(top / 4 || 1))), step = Math.max(1, Math.ceil(top / 4 / unit) * unit);
      const ticks = []; for (let v = -Math.ceil(top / step) * step; v <= Math.ceil(top / step) * step; v += step) ticks.push(v);
      data = series.map((s, i) => ({ type: 'bar', orientation: 'h', name: s.name, y: names, x: s.values.map(v => (i ? v : -v)), customdata: s.values,
        hovertemplate: '%{y}: %{customdata}<extra>' + s.name + '</extra>', marker: { color: COLORS[i] } }));
      Object.assign(layout, { barmode: 'relative', showlegend: true, height: Math.max(360, 24 * names.length + 160),
        xaxis: { title: { text: safe(spec.valueTitle || '') }, tickvals: ticks, ticktext: ticks.map(v => String(Math.abs(v))), gridcolor: '#e1e6e9' },
        yaxis: { type: 'category', automargin: true } });
      layout.margin.b = 92;
    } else if (spec.type === 'pie' || spec.type === 'donut') {
      data = [{ type: 'pie', labels: unique(spec.labels), values: series[0].values, hole: spec.type === 'donut' ? 0.55 : 0, sort: false,
        textinfo: 'percent', marker: { line: { color: '#ffffff', width: 2 } } }];
      layout.showlegend = true;
    } else if (spec.type === 'bar' || spec.type === 'line') {
      const names = unique(spec.labels), full = spec.labels.map(safe), flat = spec.type === 'bar' && !!spec.horizontal;
      data = series.map((s, i) => {
        const color = series.length > 1 ? COLORS[i % COLORS.length] : ACCENT;
        const t = { name: s.name, customdata: full, hovertemplate: '%{customdata}: %{' + (flat ? 'x' : 'y') + '}<extra>' + (series.length > 1 ? s.name : '') + '</extra>' };
        if (spec.type === 'line') return Object.assign(t, { type: 'scatter', mode: 'lines+markers', connectgaps: true, x: names, y: s.values, line: { width: 2, color }, marker: { size: 8, color } });
        const marker = { color: series.length > 1 ? color : s.values.map(v => (v < 0 ? NEGATIVE : ACCENT)) };
        return Object.assign(t, { type: 'bar', orientation: flat ? 'h' : 'v', x: flat ? s.values : names, y: flat ? names : s.values, marker });
      });
      const category = { type: 'category', automargin: flat }, value = { title: { text: safe(spec.valueTitle || '') }, automargin: true, zeroline: true, gridcolor: '#e1e6e9' };
      if (flat) {
        Object.assign(layout, { xaxis: value, yaxis: Object.assign(category, { autorange: 'reversed' }), height: Math.max(220, 24 * names.length * Math.max(1, series.length) + 110) });
        layout.margin.b = 72;
      } else {
        // a long line (months, weeks) labels only some of its positions
        Object.assign(layout, { xaxis: Object.assign(category, { tickangle: -35 }, spec.type === 'line' && names.length > 24 ? { nticks: 12 } : {}), yaxis: value, height: 440 });
        layout.margin.b = 150;   // room for slanted names above the Vibe Rounds label
      }
      if (spec.type === 'bar') layout.barmode = spec.stacked ? 'stack' : 'group';
    } else if (spec.type === 'histogram') {
      data = [{ type: 'bar', x: spec.bins.map(b => (b.from + b.to) / 2), width: spec.bins.map(b => b.to - b.from), y: spec.bins.map(b => b.count),
        customdata: spec.bins.map(b => safe(b.from + ' to ' + b.to)), hovertemplate: '%{customdata}: %{y}<extra></extra>',
        marker: { color: ACCENT, line: { color: '#ffffff', width: 1 } } }];
      Object.assign(layout, { showlegend: false, bargap: 0, xaxis: { title: { text: safe(spec.axisTitle || '') } },
        yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 92;
    } else if (spec.type === 'box') {
      const names = unique(spec.boxes.map(b => b.name)), pick = k => spec.boxes.map(b => b[k]);
      data = [{ type: 'box', x: names, q1: pick('q1'), median: pick('median'), q3: pick('q3'), lowerfence: pick('min'), upperfence: pick('max'),
        line: { color: ACCENT, width: 2 }, fillcolor: '#e7f3ee' }];
      Object.assign(layout, { showlegend: false, height: 440, xaxis: { type: 'category', tickangle: -35 },
        yaxis: { title: { text: safe(spec.valueTitle || '') }, automargin: true, gridcolor: '#e1e6e9' } });
      layout.margin.b = 150;
    } else if (spec.type === 'treemap') {
      // ids keep the same name under two parents apart
      const parents = [...new Set(spec.items.map(i => i.parent).filter(p => p !== undefined && p !== null))];
      const nodes = [...parents.map(p => ({ id: JSON.stringify([p]), name: p, parent: '', value: spec.items.filter(i => i.parent === p).reduce((t, i) => t + i.value, 0) })),
        ...spec.items.map(i => (i.parent === undefined || i.parent === null ? { id: JSON.stringify([i.name]), name: i.name, parent: '', value: i.value }
          : { id: JSON.stringify([i.parent, i.name]), name: i.name, parent: JSON.stringify([i.parent]), value: i.value }))];
      // plain colours, not a colour scale: with a scale Plotly paints the empty space around the groups dark
      const top = Math.max(...nodes.map(n => n.value), 1);
      data = [{ type: 'treemap', ids: nodes.map(n => safe(n.id)), labels: nodes.map(n => safe(n.name)), parents: nodes.map(n => safe(n.parent)), values: nodes.map(n => n.value),
        branchvalues: 'total', root: { color: '#ffffff' }, textinfo: 'label+value', hovertemplate: '%{label}: %{value}<extra></extra>', marker: { colors: nodes.map(n => STEPS[Math.min(STEPS.length - 1, Math.floor(STEPS.length * n.value / top))]) } }];
      Object.assign(layout, { showlegend: false, height: 440 });
    } else if (spec.type === 'heatmap') {
      data = [{ type: 'heatmap', x: unique(spec.x), y: unique(spec.y), z: spec.z, colorscale: SEQUENTIAL, xgap: 2, ygap: 2,
        colorbar: { title: { text: safe(spec.valueTitle || '') } }, hovertemplate: '%{y} · %{x}: %{z}<extra></extra>' }];
      Object.assign(layout, { showlegend: false, height: Math.max(360, 28 * spec.y.length + 200), xaxis: { type: 'category', tickangle: -35 },
        yaxis: { type: 'category', autorange: 'reversed', automargin: true } });
      layout.margin.b = 150;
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

  // A visualization template's figure specification (from the server) applied to the rows of a run.
  // labels: the column(s) naming a position; group: the column that splits it into series (bar) or rows (heatmap).
  const MAX_SERIES = 8, MAX_CATEGORIES = 40, MAX_EDGES = 40, MAX_LINKS = 60, MAX_COMBOS = 30, MAX_DIMS = 6, MAX_POINTS = 500;
  const text = v => (v === null || v === undefined || v === '' ? 'unknown' : String(v));
  const number = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  // distinct values in the order first seen
  const distinct = list => [...new Set(list)];

  // Long rows (position, group, value) -> one list of values per group. Cells with no row stay null.
  function pivot(rows, labelCols, groupCol, valueCol) {
    const at = r => labelCols.map(c => text(r[c])).join(' · ');
    const x = distinct(rows.map(at)), y = distinct(rows.map(r => text(r[groupCol])));
    const z = y.map(() => x.map(() => null)), col = new Map(x.map((v, i) => [v, i])), row = new Map(y.map((v, i) => [v, i]));
    rows.forEach(r => {
      const v = number(r[valueCol]);
      if (v !== null) z[row.get(text(r[groupCol]))][col.get(at(r))] += v;
    });
    return { x, y, z };
  }

  // More groups than there are colours: the smallest are added together as "Other"
  function fold(names, values) {
    const list = names.map((name, i) => ({ name, values: values[i], total: values[i].reduce((t, v) => t + Math.abs(v || 0), 0) }));
    if (list.length <= MAX_SERIES) return list.map(({ name, values: v }) => ({ name, values: v }));
    const keep = new Set([...list].sort((a, b) => b.total - a.total).slice(0, MAX_SERIES - 1));
    const rest = list.filter(s => !keep.has(s));
    return [...list.filter(s => keep.has(s)).map(({ name, values: v }) => ({ name, values: v })),
      { name: 'Other (' + rest.length + ')', values: list[0].values.map((_, i) => rest.reduce((t, s) => (s.values[i] === null ? t : (t || 0) + s.values[i]), null)) }];
  }

  function fromRows(figure, columns, rows) {
    const has = c => columns.includes(c);
    const values = figure.values.filter(has), labels = figure.labels.filter(has), group = figure.group && has(figure.group) ? figure.group : null;
    // a column the figure needs is not in the result: draw nothing rather than something else
    if (values.length !== figure.values.length || !values.length || labels.length !== figure.labels.length || (figure.group && !group)) return null;
    const type = figure.type, valueTitle = figure.valueTitle, name = r => labels.map(c => text(r[c])).join(' · ');
    if (type === 'histogram') {
      // values: [lower edge, upper edge, count]
      const bins = rows.map(r => ({ from: number(r[values[0]]), to: number(r[values[1]]), count: number(r[values[2]]) })).filter(b => b.from !== null && b.to !== null && b.count !== null);
      return { type, bins, valueTitle: values[2], axisTitle: valueTitle };
    }
    if (type === 'box') {
      // values: [min, q1, median, q3, max]
      const boxes = rows.map(r => { const [min, q1, median, q3, max] = values.map(c => number(r[c])); return { name: name(r), min, q1, median, q3, max }; }).filter(b => b.median !== null);
      return { type, boxes, valueTitle };
    }
    if (type === 'treemap') {
      // labels: [name] or [parent, name]; a treemap has no negative or empty areas
      const items = rows.map(r => ({ name: text(r[labels[labels.length - 1]]), parent: labels.length > 1 ? text(r[labels[0]]) : null, value: number(r[values[0]]) })).filter(i => i.value > 0);
      return { type, items };
    }
    if (type === 'correlation') {
      if (!group) return null;
      const p = pivot(rows, labels, group, values[0]);
      const cut = p.x.length > MAX_CATEGORIES || p.y.length > MAX_CATEGORIES;
      return { type, note: cut ? 'The chart shows the first ' + MAX_CATEGORIES + ' of each axis; the table has all of them.' : undefined, x: p.x.slice(0, MAX_CATEGORIES), y: p.y.slice(0, MAX_CATEGORIES), z: p.z.slice(0, MAX_CATEGORIES).map(r => r.slice(0, MAX_CATEGORIES)), valueTitle };
    }
    if (type === 'scattermatrix') {
      // labels: [name]; group: the point; values: [value]. One row for each value of each point.
      if (!group) return null;
      const p = pivot(rows, labels, group, values[0]);
      const dims = p.x.slice(0, MAX_DIMS), points = p.z.slice(0, MAX_POINTS).map(r => r.slice(0, MAX_DIMS));
      if (dims.length < 2 || !points.length) return null;
      return { type, note: p.x.length > MAX_DIMS || p.y.length > MAX_POINTS ? 'The chart shows the first ' + MAX_DIMS + ' names and ' + MAX_POINTS + ' points; the table has all of them.' : undefined, dims, points, valueTitle };
    }
    if (type === 'heatmap') {
      if (!group) return null;
      const p = pivot(rows, labels, group, values[0]);
      const cut = p.x.length > MAX_CATEGORIES || p.y.length > MAX_CATEGORIES;
      return { type, note: cut ? 'The chart shows the first ' + MAX_CATEGORIES + ' of each axis (' + p.x.length + ' × ' + p.y.length + ' in the rows); the table has all of them.' : undefined, x: p.x.slice(0, MAX_CATEGORIES), y: p.y.slice(0, MAX_CATEGORIES), z: p.z.slice(0, MAX_CATEGORIES).map(r => r.slice(0, MAX_CATEGORIES)), valueTitle };
    }
    if (type === 'kpi' && !rows.length) return null;
    if (type === 'venn') {
      if (!rows.length) return null;
      return { type, series: values.map(c => ({ name: c, values: [number(rows[0][c]) || 0] })) };
    }
    if (type === 'range' || type === 'bullet') {
      // values: range = [low, middle, high]; bullet = [value, low, high], where a limit may be missing
      const points = rows.map(r => { const [a, b, c] = values.map(v => number(r[v])); return type === 'range' ? { name: name(r), low: a, mid: b, high: c } : { name: name(r), value: a, low: b, high: c }; })
        .filter(p => (type === 'range' ? p.low !== null && p.mid !== null && p.high !== null : p.value !== null));
      return points.length ? { type, points, valueTitle } : null;
    }
    if (type === 'network' || type === 'sankey' || type === 'bipartite') {
      // labels: [first, second]; values: [weight]. Pairs with no patients or with the same name on both sides are left out.
      const all = rows.map(r => ({ a: text(r[labels[0]]), b: text(r[labels[1]]), value: number(r[values[0]]) })).filter(e => e.value !== null && e.value > 0 && (type !== 'network' || e.a !== e.b));
      const cap = type === 'sankey' ? MAX_LINKS : MAX_EDGES, kept = all.slice(0, cap);
      const note = all.length > cap ? 'The chart shows the first ' + cap + ' of ' + all.length + ' pairs; the table has all of them.' : undefined;
      if (!kept.length) return null;
      if (type === 'sankey' || type === 'bipartite') {
        const left = distinct(kept.map(e => e.a)), right = distinct(kept.map(e => e.b));
        return { type, note, left, right, links: kept.map(e => ({ from: left.indexOf(e.a), to: right.indexOf(e.b), value: e.value })), valueTitle };
      }
      const names = distinct(kept.flatMap(e => [e.a, e.b])), weight = new Map(names.map(n => [n, 0]));
      kept.forEach(e => { weight.set(e.a, weight.get(e.a) + e.value); weight.set(e.b, weight.get(e.b) + e.value); });
      return { type, note, nodes: names.map(name => ({ name, weight: weight.get(name) })), edges: kept.map(e => ({ a: names.indexOf(e.a), b: names.indexOf(e.b), value: e.value })), valueTitle };
    }
    if (type === 'upset') {
      // labels: [combination, member]; values: [patients in the combination]. One row for each member of a combination, in order of size.
      const groups = new Map();
      rows.forEach(r => {
        const c = text(r[labels[0]]), m = text(r[labels[1]]), v = number(r[values[0]]);
        if (v === null || v <= 0) return;
        if (!groups.has(c)) groups.set(c, { members: [], value: v });
        groups.get(c).members.push(m);
      });
      const all = [...groups.values()], kept = all.slice(0, MAX_COMBOS);
      if (!kept.length) return null;
      const total = new Map();
      kept.forEach(c => c.members.forEach(m => total.set(m, (total.get(m) || 0) + c.value)));
      const sets = [...total.keys()].sort((a, b) => total.get(b) - total.get(a) || (a < b ? -1 : 1)).slice(0, MAX_CATEGORIES);
      const note = all.length > MAX_COMBOS ? 'The chart shows the first ' + MAX_COMBOS + ' of ' + all.length + ' combinations; the table has all of them.' : undefined;
      return { type, note, sets, combos: kept.map(c => ({ members: distinct(c.members.map(m => sets.indexOf(m)).filter(j => j >= 0)), value: c.value })), valueTitle };
    }
    if (type === 'timeline') {
      // values: [first date, latest date]; a row with a missing or unreadable date is left out
      const day = v => { const t = Date.parse(text(v)); return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };
      const all = rows.map(r => ({ name: name(r), start: day(r[values[0]]), end: day(r[values[1]]) })).filter(p => p.start && p.end).map(p => (p.end < p.start ? { ...p, start: p.end, end: p.start } : p));
      if (!all.length) return null;
      return { type, note: all.length > MAX_CATEGORIES ? 'The chart shows the first ' + MAX_CATEGORIES + ' of ' + all.length + ' rows; the table has all of them.' : undefined, points: all.slice(0, MAX_CATEGORIES), valueTitle };
    }
    if (type === 'events') {
      // labels: [lane, name]; values: [date]
      const day = v => { const t = Date.parse(text(v)); return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };
      const all = rows.map(r => ({ lane: text(r[labels[0]]), name: text(r[labels[1]]), date: day(r[values[0]]) })).filter(p => p.date);
      const lanes = distinct(all.map(p => p.lane)), keep = new Set(lanes.slice(0, MAX_CATEGORIES));
      if (!all.length) return null;
      return { type, note: lanes.length > MAX_CATEGORIES ? 'The chart shows the first ' + MAX_CATEGORIES + ' of ' + lanes.length + ' lines; the table has all of them.' : undefined, points: all.filter(p => keep.has(p.lane)), valueTitle };
    }
    if (type === 'scatter') {
      const points = rows.map(r => ({ x: number(r[values[0]]), y: number(r[values[1]]) })).filter(p => p.x !== null && p.y !== null);
      return { type, points, xTitle: values[0].replace(/_/g, ' '), yTitle: values[1].replace(/_/g, ' ') };
    }
    const base = { type, horizontal: !!figure.horizontal, stacked: !!figure.stacked, valueTitle };
    if (group) {
      const p = pivot(rows, labels, group, values[0]);
      return { ...base, labels: p.x, series: fold(p.y, p.z) };
    }
    return { ...base, labels: rows.map(name), series: values.map(c => ({ name: c, values: rows.map(r => number(r[c])) })) };
  }

  const CHART_TYPES = ['bar', 'line', 'pie', 'donut', 'kpi', 'kpibar', 'pyramid', 'histogram', 'box', 'treemap', 'heatmap', 'range', 'area', 'scatter', 'bullet', 'multiples', 'network', 'timeline', 'sankey', 'events', 'waterfall', 'radar', 'overlay', 'dot', 'venn', 'parallel', 'bipartite', 'upset', 'correlation', 'scattermatrix'];
  const api = { CHART_TYPES, build, fromRows, withBrand, page, fileName, safe, CONFIG, BRAND };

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
    const points = [{ name: 'a', low: 1, mid: 2, high: 4, value: 2 }];
    for (const s of [{ type: 'range', points }, { type: 'bullet', points }, { type: 'scatter', points: [{ x: 1, y: 2 }] }, { type: 'area', labels: ['a'], series: [{ name: 's', values: [1] }] },
      { type: 'multiples', labels: ['a'], series: [{ name: 's', values: [1] }, { name: 't', values: [2] }] }]) assert.ok(build(s).layout.annotations.some(a => a.text === BRAND), s.type);
    assert.strictEqual(api.fromRows({ type: 'bullet', labels: ['g'], values: ['v', 'l', 'h'] }, ['g', 'v', 'l', 'h'], [{ g: 'm', v: 2, l: null, h: 3 }]).points[0].low, null);
    assert.strictEqual(build({ type: 'kpibar', labels: ['a', 'b'], series: [{ name: 'percent', values: [9, 4] }] }).data[0].value, 9);
    const pyramid = build({ type: 'pyramid', labels: ['0–9'], series: [{ name: 'male', values: [3] }, { name: 'female', values: [5] }] });
    assert.deepStrictEqual([pyramid.data[0].x, pyramid.data[1].x], [[-3], [5]]);
    assert.ok(pyramid.layout.xaxis.ticktext.every(t => !t.startsWith('-')));
    assert.strictEqual(build({ type: 'kpi', series: [{ name: 'a', values: [1] }, { name: 'b', values: [2] }] }).data.length, 2);
    const evil = '</script><a href="x">';
    const html = page({ type: 'bar', labels: [evil], series: [{ name: evil, values: [1] }] }, { title: evil, question: evil, facts: [evil], notes: [evil] }, 'var s="</script>";');
    assert.strictEqual(html.match(/<\/script>/g).length, 2, 'only the two real script ends');
    assert.ok(!html.includes('<a href') && html.includes(BRAND) && html.includes('not for clinical use'));
    const made = api.fromRows({ type: 'donut', labels: ['g'], values: ['n'] }, ['g', 'n'], [{ g: null, n: '4' }]);
    assert.deepStrictEqual([made.labels, made.series[0].values], [['unknown'], [4]]);
    assert.strictEqual(api.fromRows({ type: 'bar', labels: [], values: ['zz'] }, ['n'], []), null);
    // the other families, from rows to a figure with the label
    const make = (figure, rows) => api.fromRows(Object.assign({ labels: [], values: ['n'], valueTitle: 'n' }, figure), Object.keys(rows[0]), rows);
    const long = [{ a: 'x', g: 'm', n: 1 }, { a: 'x', g: 'f', n: 2 }, { a: 'y', g: 'f', n: '3' }];
    const grouped = make({ type: 'bar', labels: ['a'], group: 'g', stacked: true }, long);
    assert.deepStrictEqual(grouped.series, [{ name: 'm', values: [1, null] }, { name: 'f', values: [2, 3] }], 'no row stays blank, not zero');
    assert.strictEqual(build(grouped).layout.barmode, 'stack');
    const many = make({ type: 'bar', labels: ['a'], group: 'g' }, Array.from({ length: 11 }, (_, i) => ({ a: 'x', g: 'g' + i, n: i + 1 })));
    assert.deepStrictEqual([many.series.length, many.series[7]], [8, { name: 'Other (4)', values: [10] }]);
    const others = [
      make({ type: 'heatmap', labels: ['a'], group: 'g' }, long),
      make({ type: 'treemap', labels: ['g', 'a'] }, long),
      make({ type: 'histogram', values: ['lo', 'hi', 'n'] }, [{ lo: 0, hi: 10, n: 4 }]),
      make({ type: 'box', labels: ['a'], values: ['mn', 'q1', 'md', 'q3', 'mx'] }, [{ a: evil, mn: 1, q1: 2, md: 3, q3: 4, mx: 5 }])
    ];
    for (const s of others) {
      const f = build(s);
      assert.strictEqual(f.layout.annotations.filter(a => a.text === BRAND).length, 1, s.type);
      assert.ok(!JSON.stringify(f).includes('<a '), s.type);
    }
    assert.strictEqual(others[1].items.length, 3);
    assert.ok(/first 40/.test(make({ type: 'heatmap', labels: ['a'], group: 'g' }, Array.from({ length: 41 }, (_, i) => ({ a: 'a' + i, g: 'g', n: 1 }))).note) && !others[0].note);
    assert.strictEqual(make({ type: 'heatmap', labels: ['a'], group: 'zz' }, long), null);
    // network, timeline, sankey (V11)
    const pairs = [{ a: 'x', b: 'y', n: 3 }, { a: 'x', b: 'z', n: '1' }, { a: 'y', b: 'y', n: 9 }, { a: 'q', b: 'r', n: 0 }];
    const net = make({ type: 'network', labels: ['a', 'b'], values: ['n'] }, pairs);
    assert.deepStrictEqual([net.nodes.map(i => i.name), net.edges.length, net.nodes[0].weight], [['x', 'y', 'z'], 2, 4], 'same-name and empty pairs are left out');
    const flow = make({ type: 'sankey', labels: ['a', 'b'], values: ['n'] }, pairs);
    assert.deepStrictEqual([flow.left, flow.right, flow.links.length], [['x', 'y'], ['y', 'z'], 3], 'a name on both sides stays two nodes');
    const line = make({ type: 'timeline', labels: ['a'], values: ['s', 'e'] }, [{ a: evil, s: '2020-05-01', e: '2020-01-01' }, { a: 'n', s: null, e: '2020-01-01' }, { a: 'b', s: '2020-01-01', e: 'no' }]);
    assert.deepStrictEqual([line.points.length, line.points[0].start, line.points[0].end], [1, '2020-01-01', '2020-05-01'], 'dates are put in order and unreadable rows are left out');
    for (const s of [net, flow, line]) {
      const f = build(s);
      assert.strictEqual(f.layout.annotations.filter(a => a.text === BRAND).length, 1, s.type);
      assert.ok(!JSON.stringify(f).includes('<a '), s.type);
    }
    assert.strictEqual(make({ type: 'network', labels: ['a', 'b'], values: ['n'] }, [{ a: 'x', b: 'x', n: 1 }]), null);
    assert.ok(/first 40/.test(make({ type: 'network', labels: ['a', 'b'], values: ['n'] }, Array.from({ length: 41 }, (_, i) => ({ a: 'a' + i, b: 'b' + i, n: 1 }))).note));
    // bipartite and upset (V19b)
    const two = make({ type: 'bipartite', labels: ['a', 'b'], values: ['n'] }, pairs);
    assert.deepStrictEqual([two.left, two.right, two.links.length], [['x', 'y'], ['y', 'z'], 3], 'a name on both sides stays two dots');
    const sets = [{ c: '1', m: 'a', n: 5 }, { c: '1', m: 'b', n: 5 }, { c: '2', m: evil, n: 3 }, { c: '3', m: 'b', n: 0 }, { c: '4', m: 'b', n: 2 }, { c: '4', m: 'c', n: 2 }, { c: '4', m: 'a', n: 2 }];
    const up = make({ type: 'upset', labels: ['c', 'm'], values: ['n'] }, sets);
    assert.deepStrictEqual([up.combos.length, up.sets.length, up.combos[0].members.length, up.combos[2].members.length], [3, 4, 2, 3], 'empty combinations are left out');
    assert.strictEqual(make({ type: 'upset', labels: ['c', 'm'], values: ['n'] }, [{ c: '1', m: 'a', n: 0 }]), null);
    assert.ok(/first 30/.test(make({ type: 'upset', labels: ['c', 'm'], values: ['n'] }, Array.from({ length: 31 }, (_, i) => ({ c: 'c' + i, m: 'a', n: 1 }))).note));
    for (const s of [two, up]) {
      const f = build(s);
      assert.strictEqual(f.layout.annotations.filter(a => a.text === BRAND).length, 1, s.type);
      assert.ok(!JSON.stringify(f).includes('<a '), s.type);
    }
    // correlation and scatter matrix (V19c)
    const grid = [{ a: 'x', b: 'x', n: 1 }, { a: 'x', b: 'y', n: -0.4 }, { a: 'y', b: 'x', n: null }, { a: 'y', b: 'y', n: 1 }];
    const cor = make({ type: 'correlation', labels: ['b'], group: 'a', values: ['n'] }, grid);
    assert.deepStrictEqual([cor.x, cor.y, cor.z], [['x', 'y'], ['x', 'y'], [[1, -0.4], [null, 1]]], 'a pair with too few patients stays blank');
    assert.deepStrictEqual([build(cor).data[0].zmin, build(cor).data[0].zmax], [-1, 1]);
    assert.strictEqual(make({ type: 'correlation', labels: ['b'], group: 'zz', values: ['n'] }, grid), null);
    const dots = [{ t: 'a', p: '1', v: 1 }, { t: 'b', p: '1', v: 2 }, { t: evil, p: '1', v: 3 }, { t: 'a', p: '2', v: 4 }, { t: 'b', p: '2', v: 5 }];
    const sp = make({ type: 'scattermatrix', labels: ['t'], group: 'p', values: ['v'] }, dots);
    assert.deepStrictEqual([sp.dims.length, sp.points.length, sp.points[1]], [3, 2, [4, 5, null]]);
    assert.strictEqual(make({ type: 'scattermatrix', labels: ['t'], group: 'p', values: ['v'] }, [{ t: 'a', p: '1', v: 1 }]), null, 'one name cannot be plotted against itself');
    for (const s of [cor, sp]) {
      const f = build(s);
      assert.strictEqual(f.layout.annotations.filter(a => a.text === BRAND).length, 1, s.type);
      assert.ok(!JSON.stringify(f).includes('<a '), s.type);
    }
    const ev = make({ type: 'events', labels: ['l', 'n'], values: ['d'] }, [{ l: evil, n: evil, d: '2020-01-02' }, { l: 'x', n: 'y', d: null }]);
    assert.strictEqual(ev.points.length, 1);
    assert.ok(build(ev).layout.annotations.some(a => a.text === BRAND) && !JSON.stringify(build(ev)).includes('<a '));
    for (const type of ['waterfall', 'radar', 'overlay', 'dot', 'parallel', 'venn']) assert.ok(build({ type, labels: ['a', 'b'], series: [{ name: 'n', values: [1, 2] }, { name: 'm', values: [2, 1] }, { name: 'k', values: [1, 1] }] }).layout.annotations.some(a => a.text === BRAND), type);
    console.log('viz-chart self-test passed');
  }
})(typeof window !== 'undefined' ? window : globalThis);
