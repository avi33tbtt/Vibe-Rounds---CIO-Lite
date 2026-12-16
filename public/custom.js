'use strict';
// Plain-English analytics on the Analytics tab: draft a query, check or edit it, run it, show a table and a bar chart.
// Follows VibeRounds-Clinical-Analytics-App (index.html). Model and data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const status = $('cqStatus'), MAX_BARS = 30;
  let title = 'Custom analytic', result = null;
  const say = (kind, text) => { status.className = 'status-output ' + kind; status.textContent = text; };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const mode = () => $('cqMode').value;

  async function api(url, body) {
    const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  // A result belongs to the query, batch and mode it was run with: drop it when one of them changes
  function clear() { result = null; $('cqResult').hidden = true; }

  async function loadBatches() {
    const sel = $('cqBatch'), keep = sel.value;
    try {
      const d = await api('/api/analytics/custom/batches');
      sel.replaceChildren(new Option('All batches', ''), ...d.batches.map(b => new Option(b, b)));
      if (d.batches.includes(keep)) sel.value = keep;
      if (status.dataset.from === 'batches') say('', '');
      status.dataset.from = '';
    } catch (e) { say('error', e.message); status.dataset.from = 'batches'; }
  }

  async function busy(work) {
    const buttons = [$('cqDraft'), $('cqRun')];
    buttons.forEach(b => { b.disabled = true; });
    status.dataset.from = '';
    try { await work(); } catch (e) { say('error', 'Error: ' + e.message); }
    buttons.forEach(b => { b.disabled = false; });
  }

  const draft = () => busy(async () => {
    clear();
    $('cqSql').value = '';
    $('cqExplain').textContent = '';
    say('info', 'Asking the model for a query…');
    const d = await api('/api/analytics/custom/generate', { question: $('cqQuestion').value, mode: mode() });
    title = d.title;
    $('cqSql').value = d.sql;
    $('cqExplain').textContent = 'AI draft (' + d.model + '): ' + d.explanation + ' Check the query before you rely on the result.';
    say('success', 'Query drafted. Review it, then click Run query.');
  });

  const run = () => busy(async () => {
    clear();
    say('info', 'Running…');
    result = await api('/api/analytics/custom/run', { sql: $('cqSql').value, mode: mode(), batchId: $('cqBatch').value, title });
    show();
    say('success', result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') + (result.truncated ? ' (only the first ' + result.rows.length + ' are shown)' : ''));
  });

  // Counts arrive as text from PostgreSQL, so numbers are recognised by their form
  const isNumber = v => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const numericColumn = c => result.rows.some(r => r[c] !== null) && result.rows.every(r => r[c] === null || isNumber(r[c]));
  const cell = v => (v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

  function show() {
    const { columns, rows, scope } = result;
    $('cqTitle').textContent = result.title;
    $('cqScope').textContent = result.mode.toUpperCase() + ' · ' + scope.patients.toLocaleString() + ' patients · ' + scope.batches.join(', ') + ' · data as of ' + scope.asOf;
    const head = el('tr');
    columns.forEach(c => head.append(el('th', c)));
    const body = rows.map(r => {
      const tr = el('tr');
      columns.forEach(c => tr.append(el('td', cell(r[c]))));
      return tr;
    });
    $('cqTable').replaceChildren(head, ...body);

    // Labels are the text columns (or the first column, for example a year); values are the other numeric columns
    let labels = columns.filter(c => !numericColumn(c));
    if (!labels.length) labels = columns.slice(0, 1);
    const values = columns.filter(c => !labels.includes(c) && numericColumn(c));
    $('cqValue').replaceChildren(...values.map(c => new Option(c, c)));
    $('cqChartBox').hidden = !values.length || !rows.length;
    $('cqResult').hidden = false;
    chart(labels);
    $('cqValue').onchange = () => chart(labels);
  }

  function chart(labels) {
    const key = $('cqValue').value;
    if (!key) return $('cqChart').replaceChildren();
    const rows = result.rows.slice(0, MAX_BARS), max = Math.max(...rows.map(r => Math.abs(Number(r[key]) || 0))) || 1;
    const bars = rows.map(r => {
      const name = labels.map(c => cell(r[c])).join(' · '), value = Number(r[key]) || 0;
      const line = el('div', undefined, 'bar-row'), track = el('div', undefined, 'bar-track'), fill = el('div', undefined, value < 0 ? 'bar neg' : 'bar');
      const label = el('span', name, 'bar-label');
      label.title = name;
      fill.style.width = (100 * Math.abs(value) / max) + '%';
      track.append(fill);
      line.append(label, track, el('span', cell(r[key]), 'bar-value'));
      return line;
    });
    if (result.rows.length > MAX_BARS) bars.push(el('p', 'Chart shows the first ' + MAX_BARS + ' rows; the table has all of them.', 'an-muted'));
    $('cqChart').replaceChildren(...bars);
  }

  $('cqDraft').addEventListener('click', draft);
  $('cqRun').addEventListener('click', run);
  ['cqSql', 'cqBatch'].forEach(id => $(id).addEventListener('input', clear));
  $('cqMode').addEventListener('input', () => { clear(); $('cqSql').value = ''; $('cqExplain').textContent = ''; say('', ''); });
  // The batch list is read each time the panel is opened, so new imports show up
  $('cqPanel').addEventListener('toggle', () => { if ($('cqPanel').open) loadBatches(); });
})();
