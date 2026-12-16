'use strict';
// Plain-English analytics on the Analytics tab: draft a query, check or edit it, run it. The result goes to the Output section (output.js).
// Follows VibeRounds-Clinical-Analytics-App (index.html). Model and data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const status = $('cqStatus');
  let title = 'Custom analytic';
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
    say('info', 'Running…');
    const result = await api('/api/analytics/custom/run', { sql: $('cqSql').value, mode: mode(), batchId: $('cqBatch').value, title });
    CioOutput.addRun(result);
    say('success', result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') + (result.truncated ? ' (only the first ' + result.rows.length + ' are kept)' : '') + '. Added to Output below.');
  });

  $('cqDraft').addEventListener('click', draft);
  $('cqRun').addEventListener('click', run);
  $('cqMode').addEventListener('input', () => { $('cqSql').value = ''; $('cqExplain').textContent = ''; say('', ''); });
  // The batch list is read each time the panel is opened, so new imports show up
  $('cqPanel').addEventListener('toggle', () => { if ($('cqPanel').open) loadBatches(); });
})();
