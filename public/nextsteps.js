'use strict';
// Suggest next steps (AI): the model reads the Output tables and your earlier choices and proposes findings and templates to run
// next (POST /api/ai/next-steps). It only picks from the template catalog; each suggestion arrives checked, and nothing runs until
// you press Run. Your choices (run, skip, important, dismiss) go back with the next request; they live in this page only.
// All text is set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const FLAG = { important: 'Important', unusual: 'Unusual', caution: 'Caution', data_quality: 'Data quality', note: 'Note' };
  const decisions = [];
  let busy = false, steps = 0;

  async function api(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }
  const btn = (text, click, cls) => { const b = el('button', text, cls || 'btn-small'); b.type = 'button'; b.addEventListener('click', () => click(b)); return b; };
  const settle = (box, text) => box.replaceChildren(el('span', text, 'an-muted'));

  function findingRow(f) {
    const li = el('li'), act = el('span'), why = el('span', ' ' + f.text);
    li.append(el('strong', FLAG[f.flag] || 'Note'), why);
    if (f.run) li.append(el('span', ' (run #' + f.run + ')', 'an-muted'));
    const done = (decision, label) => { decisions.push({ kind: 'finding', text: f.text, decision }); settle(act, ' ' + label); };
    act.append(el('span', ' '), btn('Mark important', () => done('important', 'Marked important')), el('span', ' '), btn('Dismiss', () => done('dismissed', 'Dismissed')));
    li.append(act);
    return li;
  }

  async function run(sg, card, act) {
    settle(act, 'Running…');
    try {
      const population = $('cqBatch').value || '';
      const result = await api('/api/templates/run', { spec: { ...sg.spec, scope: { batch_id: population || null } }, drilldown: false });
      const added = CioOutput.addRun(result, { scopeKey: population, tag: 'template' });
      decisions.push({ kind: 'suggestion', template_id: sg.template_id, decision: 'ran' });
      card.classList.add('is-ran');
      settle(act, 'Ran as run #' + added.n + ' (' + plural(result.rows.length, 'row') + ' added to Output). Press Suggest next steps to read it.');
    } catch (e) {
      act.replaceChildren(el('span', 'Could not run: ' + e.message + ' ', 'an-muted'), btn('Try again', () => run(sg, card, act)));
    }
  }

  function suggestionCard(sg) {
    const c = el('div', undefined, 'run-card'), act = el('div', undefined, 'btn-row');
    c.append(el('strong', sg.title + ' · ' + sg.priority + ' priority'), el('p', sg.why), el('p', sg.english, 'an-muted'));
    act.append(btn('Run', () => run(sg, c, act), 'btn-small'), btn('Skip', () => {
      decisions.push({ kind: 'suggestion', template_id: sg.template_id, decision: 'skipped' });
      c.classList.add('is-skipped'); settle(act, 'Skipped. It will not be suggested again.');
    }));
    c.append(act);
    return c;
  }

  function render(d, runsRead) {
    const card = el('article', undefined, 'run-card'), head = el('header');
    head.append(el('strong', 'Next steps ' + (++steps)), el('span', ' · ' + [plural(runsRead, 'run') + ' read', d.provider, d.model, new Date().toLocaleTimeString()].filter(Boolean).join(' · ') + ' ', 'an-muted'), el('span', 'AI-generated, please review', 'an-ai-tag'));
    card.append(head);
    if (d.summary) card.append(el('p', d.summary));
    if (d.findings.length) { card.append(el('h4', 'What it noticed')); const ul = el('ul'); d.findings.forEach(f => ul.append(findingRow(f))); card.append(ul); }
    if (d.suggestions.length) {
      card.append(el('h4', 'Suggested templates'), el('p', 'Each runs on the population chosen above and the active cohort. Nothing runs until you press Run.', 'an-muted'));
      d.suggestions.forEach(sg => card.append(suggestionCard(sg)));
    } else card.append(el('p', 'No further template suggested. Run something yourself, or change the population or cohort.', 'an-muted'));
    card.append(el('p', 'Descriptive and unadjusted. These are leads to check, not conclusions or treatment advice.', 'an-muted'));
    $('outNextOut').prepend(card);
    while ($('outNextOut').children.length > 10) $('outNextOut').lastChild.remove();
    card.scrollIntoView && card.scrollIntoView({ block: 'nearest' });
  }

  async function suggest() {
    if (busy) return;
    const runs = CioInsights.payload();
    if (!runs.length) { CioOutput.say('error', 'Run a query or template first: the assistant needs results to read.'); return; }
    const b = $('outSuggest'), label = b.textContent;
    busy = true; b.disabled = true; b.textContent = 'Thinking…';
    CioOutput.say('info', 'Reading ' + plural(runs.length, 'run') + ' and your earlier choices (up to 90 seconds)…');
    try {
      const d = await api('/api/ai/next-steps', { runs, decisions, batchId: $('cqBatch').value || '' });
      render(d, d.sent.runs);
      CioOutput.say('success', 'Next steps ready: ' + plural(d.suggestions.length, 'suggestion') + '.');
    } catch (e) { CioOutput.say('error', 'Could not get next steps: ' + e.message); }
    finally { busy = false; b.textContent = label; b.disabled = !CioOutput.runs.length; }
  }

  $('outSuggest').addEventListener('click', suggest);
  window.CioNextSteps = { suggest, decisions };
})();
