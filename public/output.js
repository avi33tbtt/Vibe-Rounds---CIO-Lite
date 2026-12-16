'use strict';
// Output section on the Analytics tab: every run is kept here as a card with its table and chart, newest on top.
// Follows #outputSection of VibeRounds-Clinical-Analytics-App (index.html). Run and data text is only ever set with textContent.
(function () {
  const MAX_BARS = 30;
  const $ = id => document.getElementById(id);
  const runs = [];
  let seq = 0;
  const hidden = { charts: false, tables: false };   // 'all' switches; a run keeps its own choice until one is used
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

  // Counts arrive as text from PostgreSQL, so numbers are recognised by their form
  const isNumber = v => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const cell = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  function table(run) {
    const t = el('table'), head = el('tr');
    run.columns.forEach(c => head.append(el('th', c)));
    t.append(head);
    run.rows.forEach(r => {
      const tr = el('tr');
      run.columns.forEach(c => tr.append(el('td', cell(r[c]))));
      t.append(tr);
    });
    const wrap = el('div', undefined, 'table-wrap');
    wrap.append(t);
    return wrap;
  }

  function chart(run) {
    const numeric = c => run.rows.some(r => r[c] !== null) && run.rows.every(r => r[c] === null || isNumber(r[c]));
    // Labels are the text columns (or the first column, for example a year); values are the other numeric columns
    let labels = run.columns.filter(c => !numeric(c));
    if (!labels.length) labels = run.columns.slice(0, 1);
    const values = run.columns.filter(c => !labels.includes(c) && numeric(c));
    if (!values.length || !run.rows.length) return null;

    const box = el('div', undefined, 'run-chart'), pick = el('select'), bars = el('div');
    values.forEach(c => pick.append(new Option(c, c)));
    const label = el('label', 'Chart value ', 'an-muted');
    label.append(pick);
    const draw = () => {
      const key = pick.value, rows = run.rows.slice(0, MAX_BARS);
      const max = Math.max(...rows.map(r => Math.abs(Number(r[key]) || 0))) || 1;
      const lines = rows.map(r => {
        const name = labels.map(c => cell(r[c])).join(' · '), value = Number(r[key]) || 0;
        const line = el('div', undefined, 'bar-row'), track = el('div', undefined, 'bar-track');
        const fill = el('div', undefined, value < 0 ? 'bar neg' : 'bar'), text = el('span', name, 'bar-label');
        text.title = name;
        fill.style.width = (100 * Math.abs(value) / max) + '%';
        track.append(fill);
        line.append(text, track, el('span', cell(r[key]), 'bar-value'));
        return line;
      });
      if (run.rows.length > MAX_BARS) lines.push(el('p', 'Chart shows the first ' + MAX_BARS + ' rows; the table has all of them.', 'an-muted'));
      bars.replaceChildren(...lines);
    };
    pick.addEventListener('change', draw);
    draw();
    box.append(label, bars);
    return box;
  }

  function card(run) {
    const a = el('article', undefined, 'run-card');
    const head = el('header');
    head.append(el('strong', 'Run #' + run.n + ' · ' + run.title));
    const tools = el('span', undefined, 'run-tools');
    run.btn = {};
    [['charts', 'chart'], ['tables', 'table']].forEach(([what, word]) => {
      const b = el('button', undefined, 'btn-small');
      b.type = 'button';
      b.addEventListener('click', () => { run.hide[what] = !run.hide[what]; apply(run); });
      run.btn[what] = b; run.word = Object.assign(run.word || {}, { [what]: word });
      tools.append(b);
    });
    const rm = el('button', 'Remove', 'btn-small');
    rm.type = 'button';
    rm.addEventListener('click', () => remove(run));
    tools.append(rm);
    head.append(tools);
    a.append(head);
    const when = new Date(run.ranAt).toLocaleString();
    const parts = [run.mode.toUpperCase(), run.patients.toLocaleString() + ' patients', run.population, 'data as of ' + run.asOf, when];
    a.append(el('p', parts.join(' · '), 'an-muted'));
    run.chartEl = chart(run);
    if (run.chartEl) a.append(run.chartEl);
    run.tableEl = table(run);
    a.append(run.tableEl);
    if (run.truncated) a.append(el('p', 'Only the first ' + run.rows.length + ' rows are kept.', 'an-muted'));
    return a;
  }

  // Shows or hides one run's chart and table and labels its buttons
  function apply(run) {
    if (run.chartEl) run.chartEl.hidden = run.hide.charts;
    run.tableEl.hidden = run.hide.tables;
    run.btn.charts.hidden = !run.chartEl;
    run.btn.charts.textContent = (run.hide.charts ? 'Show' : 'Hide') + ' chart';
    run.btn.tables.textContent = (run.hide.tables ? 'Show' : 'Hide') + ' table';
  }

  function remove(run) {
    runs.splice(runs.indexOf(run), 1);
    run.el.remove();
    refresh();
  }

  function setAll(what) {
    hidden[what] = !hidden[what];
    runs.forEach(r => { r.hide[what] = hidden[what]; apply(r); });
    refresh();
  }

  function refresh() {
    $('outCharts').textContent = (hidden.charts ? 'Show' : 'Hide') + ' all charts';
    $('outTables').textContent = (hidden.tables ? 'Show' : 'Hide') + ' all tables';
    ['outCharts', 'outTables', 'outClear'].forEach(id => { $(id).disabled = !runs.length; });
    $('outEmpty').hidden = runs.length > 0;
    $('outCount').textContent = runs.length ? '(' + runs.length + ' run' + (runs.length === 1 ? '' : 's') + ')' : '';
  }

  // result is the reply of /api/analytics/custom/run
  function addRun(result) {
    const run = {
      n: ++seq, title: result.title, ranAt: new Date().toISOString(), mode: result.mode,
      patients: result.scope.patients, population: result.scope.batches.join(', '), asOf: result.scope.asOf,
      columns: result.columns, rows: result.rows, truncated: !!result.truncated,
      hide: { charts: hidden.charts, tables: hidden.tables }   // a new run follows the 'all' switches
    };
    run.el = card(run);
    apply(run);
    runs.unshift(run);
    $('outRuns').prepend(run.el);
    $('outputSection').open = true;
    refresh();
    return run;
  }

  $('outCharts').addEventListener('click', () => setAll('charts'));
  $('outTables').addEventListener('click', () => setAll('tables'));
  $('outClear').addEventListener('click', () => {
    if (runs.length && !confirm('Remove all runs from the Output section?')) return;
    runs.splice(0).forEach(r => r.el.remove());
    refresh();
  });

  window.CioOutput = { addRun, runs };
  refresh();
})();
