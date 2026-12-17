'use strict';
// Output section on the Analytics tab: every run is kept here as a card with its table and chart, newest on top.
// Follows #outputSection of VibeRounds-Clinical-Analytics-App (index.html). Run and data text is only ever set with textContent.
(function () {
  const MAX_BARS = 30, MAX_POINTS = 200;   // rows drawn: any run, a visualization template
  const $ = id => document.getElementById(id);
  const runs = [];
  let seq = 0;
  const hidden = { charts: false, tables: false };   // 'all' switches; a run keeps its own choice until one is used
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

  // Counts arrive as text from PostgreSQL, so numbers are recognised by their form
  const isNumber = v => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const cell = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  // ---- CSV, built in the browser from the rows already shown ----
  // A text cell that a spreadsheet would run as a formula gets a leading apostrophe; plain numbers stay numbers
  function csvCell(v) {
    let s = cell(v);
    if (/^[=+\-@\t\r]/.test(s) && !isNumber(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  const csvLines = lines => lines.map(line => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const toCsv = (columns, rows) => csvLines([columns, ...rows.map(r => columns.map(c => r[c]))]);
  const fileName = (run, what) => 'run-' + run.n + '-' + (String(run.title).replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'table') + what + '.csv';
  const saveCsv = (name, text) => saveFile(name, 'text/csv;charset=utf-8', '\ufeff' + text);   // BOM: Excel then reads UTF-8

  function saveFile(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type })), a = el('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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
    // Every output table comes with its own download button
    const csv = el('button', 'Download CSV', 'btn-small');
    csv.type = 'button';
    csv.addEventListener('click', () => saveCsv(fileName(run, ''), toCsv(run.columns, run.rows)));
    const block = el('div', undefined, 'table-block');
    block.append(wrap, csv);
    return block;
  }

  // Columns that may name a person: a downloaded file would carry them out of the app
  const IDENTIFIES = /patient_?id|(^|_)id$|mrn|birth_?date|(^|_)name_of_patient/i;

  // What the downloaded HTML says about the chart. No query, no case IDs.
  function contextOf(run, key, cut, note) {
    const facts = ['Population: ' + run.population, run.patients.toLocaleString() + ' patients', 'Method: ' + run.mode.toUpperCase(), 'Data as of ' + run.asOf,
      'Run ' + new Date(run.ranAt).toLocaleString(), 'File made ' + new Date().toLocaleString()];
    if (run.enrich) facts.push(run.enrich);
    const notes = [...(run.warnings || [])];
    if (note) notes.push(note);
    if (cut) notes.push('The chart shows the first ' + (run.figure ? MAX_POINTS : MAX_BARS) + ' of ' + run.rows.length + ' rows.');
    if (run.truncated) notes.push('The query result was cut at ' + run.rows.length + ' rows.');
    return { title: run.title + (key ? ' (' + key + ')' : ''), question: run.template ? run.template.english : '', facts, notes };
  }

  // A visualization run says how it is to be drawn. Also read from uploaded files, so every field is checked.
  function figureOf(f) {
    if (!f || typeof f !== 'object' || !CioChart.CHART_TYPES.includes(f.type)) return null;
    const names = v => (Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 20) : []);
    return { type: f.type, labels: names(f.labels), values: names(f.values), horizontal: !!f.horizontal, stacked: !!f.stacked,
      group: typeof f.group === 'string' ? f.group.slice(0, 200) : undefined, valueTitle: str(f.valueTitle, 200) };
  }

  function chart(run) {
    const numeric = c => run.rows.some(r => r[c] !== null) && run.rows.every(r => r[c] === null || isNumber(r[c]));
    // Labels are the text columns (or the first column, for example a year); values are the other numeric columns
    let labels = run.columns.filter(c => !numeric(c));
    if (!labels.length) labels = run.columns.slice(0, 1);
    const values = run.columns.filter(c => !labels.includes(c) && numeric(c));
    if (!run.rows.length || (!run.figure && !values.length)) return null;

    const box = el('div', undefined, 'run-chart'), pick = el('select'), plot = el('div', undefined, 'run-plot');
    values.forEach(c => pick.append(new Option(c, c)));
    const label = el('label', 'Chart value ', 'an-muted');
    label.append(pick);
    const shownRows = run.figure ? MAX_POINTS : MAX_BARS, cut = run.rows.length > shownRows;
    const own = run.figure && CioChart.fromRows(run.figure, run.columns, run.rows.slice(0, shownRows));
    const spec = () => {
      if (own) return own;
      const key = pick.value, rows = run.rows.slice(0, MAX_BARS);
      return { type: 'bar', horizontal: true, valueTitle: key, labels: rows.map(r => labels.map(c => cell(r[c])).join(' · ')),
        series: [{ name: key, values: rows.map(r => Number(r[key]) || 0) }] };
    };
    if (!own && !values.length) return null;
    label.hidden = !!own;
    const draw = () => CioChart.draw(plot, spec());
    const get = el('button', 'Download HTML', 'btn-small');
    get.type = 'button';
    get.addEventListener('click', async () => {
      if ((run.patientLevel || run.columns.some(c => IDENTIFIES.test(c))) && !confirm('This chart may identify patients. The downloaded file leaves the app’s sign-in protection. Download it?')) return;
      get.disabled = true;
      try { await CioChart.download(spec(), contextOf(run, own ? '' : pick.value, cut, own && own.note)); }
      catch (e) { say('error', 'Could not download the chart: ' + e.message); }
      get.disabled = false;
    });
    pick.addEventListener('change', draw);
    draw();
    const tools = el('div', undefined, 'run-tools');
    tools.append(label, get);
    box.append(tools, plot);
    if (own && own.note) box.append(el('p', own.note, 'an-muted'));
    if (cut) box.append(el('p', 'Chart shows the first ' + shownRows + ' rows; the table has all of them.', 'an-muted'));
    return box;
  }

  const forget = run => { const plot = run.chartEl && run.chartEl.querySelector('.run-plot'); if (plot) CioChart.destroy(plot); };

  // ---- Drill-down: the case IDs behind each result row ----
  function smallButton(text, click) {
    const b = el('button', text, 'btn-small');
    b.type = 'button';
    b.addEventListener('click', () => click(b));
    return b;
  }

  async function copy(btn, ids) {
    const was = btn.textContent;
    try { await navigator.clipboard.writeText(ids.join('\n')); btn.textContent = 'Copied'; }
    catch (e) { btn.textContent = 'Copy failed'; }   // clipboard needs https or localhost: use Download CSV instead
    setTimeout(() => { btn.textContent = was; }, 1200);
  }

  function drillBlock(run) {
    const d = run.drill, box = el('div', undefined, 'run-drill');
    box.append(el('h4', 'Case IDs by group'));
    if (!d.available) { box.append(el('p', 'Case IDs are not available for this query (' + (d.reason || 'unknown reason') + ').', 'an-muted')); return box; }
    const groups = d.rows.map((g, i) => g && { row: run.rows[i], ids: g.ids, total: g.total, truncated: g.truncated }).filter(Boolean);
    const t = el('table'), head = el('tr');
    [...run.columns, 'Cases', 'Case IDs'].forEach(c => head.append(el('th', c)));
    t.append(head);
    groups.forEach(g => {
      const tr = el('tr'), ids = el('td'), more = el('details'), list = el('div', undefined, 'drill-ids');
      run.columns.forEach(c => tr.append(el('td', cell(g.row[c]))));
      more.append(el('summary', g.truncated ? 'First ' + g.ids.length + ' of ' + g.total : 'Show ' + g.ids.length, 'an-muted'), list);
      // Drawn when first opened: there can be many thousands of IDs in all
      more.addEventListener('toggle', () => {
        if (!more.open || list.childNodes.length) return;
        g.ids.forEach(id => {
          const b = el('button', id, 'pe-id');
          b.type = 'button'; b.title = 'Open in the Patient data explorer';
          b.addEventListener('click', () => CioExplorer.open(id, b, run.scopeKey));
          list.append(b);
        });
        list.append(smallButton('Copy these IDs', btn => copy(btn, g.ids)));
      });
      ids.append(more);
      tr.append(el('td', String(g.total)), ids);
      t.append(tr);
    });
    const wrap = el('div', undefined, 'table-wrap'), tools = el('div', undefined, 'run-tools'), all = [...new Set(groups.flatMap(g => g.ids))];
    wrap.append(t);
    tools.append(smallButton('Download case IDs CSV', () => saveCsv(fileName(run, '-case-ids'),
      csvLines([[...run.columns, 'case_id'], ...groups.flatMap(g => g.ids.map(id => [...run.columns.map(c => g.row[c]), id]))]))),
      smallButton('Copy all IDs (' + all.length + ')', btn => copy(btn, all)));
    const skipped = d.rows.length - groups.length, notes = ['IDs are the patients in each group’s rows, so “Cases” can differ from a count column in the query.'];
    if (groups.some(g => g.truncated)) notes.push('Long lists are cut at ' + d.cap + ' IDs per group, also in the copy and CSV.');
    if (skipped) notes.push(skipped + ' row' + (skipped === 1 ? ' has' : 's have') + ' no IDs because it cannot be told apart from another.');
    if (run.rows.length > d.rows.length) notes.push('Only the first ' + d.rows.length + ' rows have IDs.');
    box.append(wrap, tools, el('p', notes.join(' '), 'an-muted'));
    return box;
  }

  const valuesText = values => values.map((v, i) => '$' + (i + 1) + ' = ' + JSON.stringify(v)).join(' · ');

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
    if (run.sql) {
      tools.append(window.CioSaved ? CioSaved.copyButton(() => run.sql) : el('span'));
    }
    // A template query holds $1, $2 … in place of its values, so as a saved query it could never run again
    if (run.sql && !/\$\d/.test(run.sql)) {
      const sv = el('button', 'Save query', 'btn-small');
      sv.type = 'button';
      sv.title = 'Keep this query in Saved queries';
      sv.addEventListener('click', async () => {
        sv.disabled = true;
        try {
          const d = await CioSaved.save({ title: run.title, mode: run.mode, sql: run.sql });
          sv.textContent = d.already ? 'Already saved' : 'Saved';
          say('success', d.already ? 'That query was already in Saved queries.' : 'Saved the query "' + run.title + '" to Saved queries.');
        } catch (e) { sv.disabled = false; say('error', 'Could not save the query: ' + e.message); }
      });
      tools.append(sv);
    }
    const rm = el('button', 'Remove', 'btn-small');
    rm.type = 'button';
    rm.addEventListener('click', () => remove(run));
    tools.append(rm);
    head.append(tools);
    a.append(head);
    const when = new Date(run.ranAt).toLocaleString();
    const parts = [run.mode.toUpperCase(), run.patients.toLocaleString() + ' patients', run.population, 'data as of ' + run.asOf, when];
    if (run.enrich) parts.push(run.enrich);
    if (run.tag) parts.push(run.tag);
    a.append(el('p', parts.join(' · '), 'an-muted'));
    if (run.patientLevel) a.append(el('p', 'Patient-level: shown here only. Not kept in saved sessions or output files, and not sent to the AI.', 'an-muted'));
    if (run.template) a.append(el('p', run.template.english));   // the question a template run answers
    if (run.sql) {   // the query that gave this output
      const q = el('details', undefined, 'run-query');
      q.open = true;
      q.append(el('summary', 'Query', 'an-muted'), el('pre', run.sql));
      if (run.template && run.template.values.length) q.append(el('p', 'Values: ' + valuesText(run.template.values), 'an-muted'));
      a.append(q);
    }
    run.chartEl = chart(run);
    if (run.chartEl) a.append(run.chartEl);
    run.tableEl = table(run);
    a.append(run.tableEl);
    if (run.drill) { run.drillEl = drillBlock(run); a.append(run.drillEl); }
    if (run.truncated) a.append(el('p', 'Only the first ' + run.rows.length + ' rows are kept.', 'an-muted'));
    return a;
  }

  // Shows or hides one run's chart and table and labels its buttons
  function apply(run) {
    if (run.chartEl) run.chartEl.hidden = run.hide.charts;
    run.tableEl.hidden = run.hide.tables;
    if (run.drillEl) run.drillEl.hidden = run.hide.tables;
    run.btn.charts.hidden = !run.chartEl;
    run.btn.charts.textContent = (run.hide.charts ? 'Show' : 'Hide') + ' chart';
    run.btn.tables.textContent = (run.hide.tables ? 'Show' : 'Hide') + ' table';
  }

  function remove(run) {
    forget(run);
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
    ['outCharts', 'outTables', 'outClear', 'outDownload', 'outSaveSession', 'outInsights', 'outSuggest'].forEach(id => { $(id).disabled = !runs.length; });
    $('outEmpty').hidden = runs.length > 0;
    $('outCount').textContent = runs.length ? '(' + runs.length + ' run' + (runs.length === 1 ? '' : 's') + ')' : '';
  }

  // V3 / V5: how many records in the run's population took an approved code, per joined domain
  const DOMAIN = { dx: 'conditions', rx: 'medications', ob: 'labs / vitals', pr: 'procedures', al: 'allergies', im: 'immunizations' };
  const enrichText = e => (typeof e === 'string' ? e.slice(0, 300) : e && e.counts ? 'enriched records: ' + Object.entries(e.counts).map(([d, n]) => DOMAIN[d] + ' ' + n.toLocaleString()).join(', ') : '');

  // What a template run keeps beside a plain one: its question, the bound values and the specification that made them.
  // Also used on uploaded files, so everything is checked. The specification is only kept, never run from here.
  function templateOf(x) {
    if (!x || typeof x.english !== 'string' || !x.english || !x.spec || typeof x.spec !== 'object' || Array.isArray(x.spec)) return null;
    if (JSON.stringify(x.spec).length > 20000) return null;
    const values = Array.isArray(x.values) && JSON.stringify(x.values).length <= 20000 ? x.values : [];
    return { english: x.english.slice(0, 2000), values, spec: x.spec, spec_hash: String(x.spec_hash || '').slice(0, 64) };
  }

  const warningsOf = w => (Array.isArray(w) ? w.filter(x => typeof x === 'string').slice(0, 20).map(x => x.slice(0, 500)) : []);

  // result is the reply of /api/analytics/custom/run or /api/templates/run
  function addRun(result, meta) {
    meta = meta || {};
    const run = {
      n: meta.n ? (seq = Math.max(seq, meta.n)) && meta.n : ++seq, title: result.title, ranAt: meta.ranAt || new Date().toISOString(), tag: meta.tag, mode: result.mode, sql: typeof result.sql === 'string' ? result.sql.slice(0, 8000) : '',
      patients: result.scope.patients, population: (result.scope.cohort ? 'cohort ' + result.scope.cohort.name + ' · ' : '') + result.scope.batches.join(', '), asOf: result.scope.asOf,
      columns: result.columns, rows: result.rows, truncated: !!result.truncated,
      drill: result.drilldown, scopeKey: meta.scopeKey,   // case IDs stay in the browser: they are not part of the output JSON
      hide: { charts: hidden.charts, tables: hidden.tables },   // a new run follows the 'all' switches
      enrich: enrichText(result.scope.enrich),
      template: templateOf(result),
      figure: figureOf(result.figure_spec),
      patientLevel: !!result.patient_level,   // one person's record: on screen only
      warnings: warningsOf([...new Set([...(result.limitations || []), ...(result.warnings || [])])])
    };
    run.el = card(run);
    apply(run);
    if (meta.append) { runs.push(run); $('outRuns').append(run.el); } else { runs.unshift(run); $('outRuns').prepend(run.el); }
    $('outputSection').open = true;
    refresh();
    return run;
  }

  // ---- Download / upload ----
  const FORMAT = 'cio-lite-output', MAX_FILE = 50 * 1024 * 1024, MAX_RUNS = 500;
  const say = (kind, text) => { $('outStatus').className = 'status-output ' + kind; $('outStatus').textContent = text; };
  const str = (v, max) => String(v == null ? '' : v).slice(0, max);

  // The runs as saved in a file or a session, or sent to the AI: newest first, with no case IDs and no patient-level runs
  const serialize = () => runs.filter(r => !r.patientLevel).map(r => ({ n: r.n, title: r.title, ran_at: r.ranAt, mode: r.mode, sql: r.sql, patients: r.patients, population: r.population, as_of: r.asOf, enrich: r.enrich || undefined, ...(r.template || {}), warnings: r.warnings.length ? r.warnings : undefined, figure_spec: r.figure || undefined, columns: r.columns, rows: r.rows, truncated: r.truncated }));

  function download() {
    const data = { format: FORMAT, version: 1, exported_at: new Date().toISOString(), runs: serialize() };
    data.run_count = data.runs.length;
    saveFile('cio-lite-output-' + new Date().toISOString().slice(0, 10) + '.json', 'application/json', JSON.stringify(data));
    const left = runs.length - data.run_count;
    say('success', 'Downloaded ' + data.run_count + ' run' + (data.run_count === 1 ? '' : 's') + (left ? '. Patient-level runs are not included (' + left + ').' : '.'));
  }

  // A file is checked before anything is drawn; a run that does not fit the shape is skipped
  function runFrom(r) {
    if (!r || typeof r !== 'object' || !Array.isArray(r.columns) || !Array.isArray(r.rows)) return null;
    const columns = r.columns.map(c => str(c, 200));
    const rows = r.rows.filter(x => x && typeof x === 'object' && !Array.isArray(x)).slice(0, 10000);
    const patients = Number(r.patients), when = new Date(r.ran_at);
    return { result: { ...templateOf(r), warnings: r.warnings, figure_spec: r.figure_spec, title: str(r.title || 'Run', 200), mode: ['v1', 'v2', 'v3', 'v4', 'v5'].includes(r.mode) ? r.mode : 'v2', sql: typeof r.sql === 'string' ? r.sql.slice(0, 8000) : '', columns, rows, truncated: !!r.truncated,
      scope: { patients: Number.isFinite(patients) ? patients : 0, batches: [str(r.population, 300)], asOf: str(r.as_of, 40), enrich: str(r.enrich, 300) } },
      meta: { ranAt: isNaN(when) ? new Date().toISOString() : when.toISOString(), tag: 'uploaded', append: true } };
  }

  // Adds runs from a file or a session below any runs already here (they are listed newest first)
  function load(list, tag, keepNumbers) {
    let n = 0, bad = 0;
    list.slice(0, MAX_RUNS).forEach(r => {
      const x = runFrom(r), num = Number(r && r.n);
      if (x) { x.meta.tag = tag; if (keepNumbers && Number.isInteger(num) && num > 0 && num < 1e6) x.meta.n = num; addRun(x.result, x.meta); n++; } else bad++;
    });
    return { n, bad };
  }

  // Replaces the Output section with the runs of a saved session; the caller has already asked the person
  function replaceWith(list, tag) {
    runs.splice(0).forEach(r => { forget(r); r.el.remove(); });
    seq = 0;
    const res = load(list, tag, true);   // runs keep their numbers; new runs continue after the highest
    refresh();
    return res;
  }

  async function upload(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try {
      if (f.size > MAX_FILE) throw new Error('That file is too large (50 MB limit).');
      const d = JSON.parse(await f.text());
      if (!d || d.format !== FORMAT || !Array.isArray(d.runs)) throw new Error('This is not an output file downloaded from this section.');
      const { n, bad } = load(d.runs, 'uploaded');
      say(n ? 'success' : 'error', 'Loaded ' + n + ' run' + (n === 1 ? '' : 's') + ' from ' + f.name + (bad ? ' (' + bad + ' skipped)' : '') + '.');
    } catch (e) { say('error', 'Could not load the file: ' + e.message); }
  }

  $('outDownload').addEventListener('click', download);
  $('outUpload').addEventListener('click', () => $('outFile').click());
  $('outFile').addEventListener('change', e => upload(e.target));
  $('outCharts').addEventListener('click', () => setAll('charts'));
  $('outTables').addEventListener('click', () => setAll('tables'));
  $('outClear').addEventListener('click', () => {
    if (runs.length && !confirm('Remove all runs from the Output section?')) return;
    runs.splice(0).forEach(r => { forget(r); r.el.remove(); });
    refresh();
  });

  window.CioOutput = { addRun, runs, serialize, replaceWith, say };
  refresh();
})();
