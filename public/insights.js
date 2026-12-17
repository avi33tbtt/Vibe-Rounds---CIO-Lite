'use strict';
// Insights on all output (AI): sends the result tables of the Output section to POST /api/ai/insights and shows the reading.
// The server removes patient-id style columns and caps rows; the API key never leaves the server. All text is set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  let busy = false;

  // Only what the model reads: no query text, no template specification, no case IDs (those are not in the output data anyway)
  const payload = () => CioOutput.serialize().slice().reverse().map(r => ({ n: r.n, title: r.title, mode: r.mode, population: r.population, patients: r.patients, english: r.english, columns: r.columns, rows: r.rows.slice(0, 40), total_rows: r.rows.length, truncated: r.truncated }));   // the server caps again; this keeps the request small

  function show(d) {
    const out = $('outInsOut'), s = d.sent || {};
    const head = el('div'), body = el('div', d.text), foot = el('p', 'Descriptive and unadjusted: it points to patterns in the tables, not to causes or treatment advice.', 'an-muted');
    head.append(el('span', 'AI-generated, please review', 'an-ai-tag'), el('span', ' ' + [d.provider, d.model, 'sent ' + plural(s.runs || 0, 'table') + ' (' + plural(s.rows || 0, 'row') + ')',
      s.dropped ? s.dropped + ' left out: too large' : '', s.columnsDropped ? plural(s.columnsDropped, 'column') + ' removed (identifiers or free text)' : '', 'tables only, rows capped'].filter(Boolean).join(' · '), 'an-muted'));
    body.style.whiteSpace = 'pre-wrap';
    const close = el('button', 'Close', 'btn-small'); close.type = 'button'; close.addEventListener('click', () => { out.hidden = true; });
    out.replaceChildren(head, body, foot, close);
    out.hidden = false;
  }

  async function run() {
    if (busy) return;
    if (!CioOutput.runs.length) { CioOutput.say('error', 'Nothing to analyse here yet: run a query or template first.'); return; }
    const btn = $('outInsights'), label = btn.textContent, out = $('outInsOut');
    busy = true; btn.disabled = true; btn.textContent = 'Analysing…';
    out.replaceChildren(el('span', 'Asking the model (up to 60 seconds)…', 'an-muted')); out.hidden = false;
    try {
      const r = await fetch('/api/ai/insights', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ runs: payload() }) });
      if (r.status === 401) { location.href = '/login'; return; }
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
      show(d);
      CioOutput.say('success', 'Insights ready for ' + plural(d.sent.runs, 'run') + '.');
    } catch (e) { out.hidden = true; CioOutput.say('error', 'Could not get insights: ' + e.message); }
    finally { busy = false; btn.textContent = label; btn.disabled = !CioOutput.runs.length; }
  }

  $('outInsights').addEventListener('click', run);
  window.CioInsights = { run, payload };
})();
