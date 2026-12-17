'use strict';
// Context suggestions on the Analytics tab: pick a diagnosis, ask the AI for contextual elements and pathways, run one and
// see the result in Output. Suggestions live in this page only and are cleared when the population or cohort changes.
// Model and data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const STATUS = { ready: 'Ready', partial: 'Partial', unavailable: 'Not in this data' };
  // what an element's analyses show when they are not limited to its own code
  const LISTS = { MedicationRequest: 'medications', Procedure: 'procedures', Immunization: 'immunizations' };

  let diagnoses = [], dx = null, busy = false, loaded = false, version = 0, listing = 0, wait = null;

  const say = (kind, text) => { $('cxStatus').className = 'status-output ' + kind; $('cxStatus').textContent = text; };
  const batch = () => $('cqBatch').value || '';
  async function api(url, body) {
    const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  function buttons() {
    $('cxSuggest').disabled = busy || !$('cxDx').value;
    $('cxResults').querySelectorAll('button').forEach(b => { b.disabled = busy || b.dataset.locked === '1'; });
  }

  async function loadDiagnoses() {
    const mine = ++listing, keep = $('cxDx').value;
    loaded = true;
    try {
      const typed = $('cxSearch').value.trim();
      const d = await api('/api/context/diagnoses?batchId=' + encodeURIComponent(batch()) + '&q=' + encodeURIComponent(typed));
      if (mine !== listing) return;
      diagnoses = d.diagnoses;
      $('cxDx').replaceChildren(...diagnoses.map(x => new Option((x.display || x.code) + ' (' + x.code + ') · ' + (x.kind ? 'finding · ' : '') + plural(x.patients, 'patient'), JSON.stringify({ system: x.system, code: x.code, kind: x.kind }))),
        ...(typed ? [new Option('Ask about “' + typed + '” (typed, not from your data)', JSON.stringify({ typed: true, display: typed }))] : []));
      if ([...$('cxDx').options].some(o => o.value === keep)) $('cxDx').value = keep;
      $('cxCount').textContent = !diagnoses.length ? (typed ? 'Not found in your data: you can still ask about what you typed.' : 'Nothing found.') : d.truncated ? 'Showing the ' + diagnoses.length + ' most common: search to find others.' : diagnoses.length + ' conditions and findings.';
    } catch (e) {
      if (mine !== listing) return;
      diagnoses = []; loaded = false;
      $('cxDx').replaceChildren(); $('cxCount').textContent = 'Diagnoses unavailable: ' + e.message;
    }
    buttons();
  }

  function clear() {
    version++; dx = null;
    $('cxResults').replaceChildren();
    say('', '');
  }

  const badge = s => el('span', STATUS[s] || s, 'tp-badge ' + s);
  function card(title, status, runLabel, run) {
    const box = el('article', undefined, 'run-card'), head = el('header');
    head.append(el('strong', title), badge(status));
    const b = el('button', runLabel, 'btn-small');
    b.type = 'button';
    b.addEventListener('click', run);
    if (status === 'unavailable') { b.dataset.locked = '1'; b.disabled = true; b.title = 'Not in this data, so it cannot run'; }
    box.append(head);
    return { box, button: b };
  }
  const reasons = (box, list) => { if (list.length) box.append(el('p', list.join(' '), 'an-muted')); };

  function elementCard(e) {
    const name = e.display || e.code;
    const { box, button } = card(name, e.status, 'Run element', () => run({ element: e }, name));
    box.append(el('p', [e.resource, e.system.includes('loinc') ? 'LOINC' : e.system.includes('snomed') ? 'SNOMED CT' : e.system.includes('rxnorm') ? 'RxNorm' : 'CVX', e.code, e.unit].filter(Boolean).join(' · '), 'an-muted'));
    if (e.why) box.append(el('p', e.why));
    reasons(box, e.reasons);
    if (LISTS[e.resource]) box.append(el('p', 'Running this lists the most common ' + LISTS[e.resource] + ' among these patients, not only this code.', 'an-muted'));
    if (e.resource === 'Condition') box.append(el('p', 'Running this counts, over all patients, who has both diagnoses.', 'an-muted'));
    if (e.status === 'unavailable') box.append(el('p', 'Cannot run on this data.', 'an-muted'));
    else if (e.status === 'partial') box.append(el('p', 'Runs what the data supports; see the reasons above.', 'an-muted'));
    box.append(button);
    return box;
  }

  function pathwayCard(p) {
    const { box, button } = card(p.name, p.status, 'Run pathway', () => run({ pathway: p }, p.name));
    if (p.purpose) box.append(el('p', p.purpose));
    const ol = el('ol');
    p.steps.forEach(s => {
      const li = el('li', s.english || s.template_id);
      if (s.timing) li.append(el('div', 'Timing: ' + s.timing + (s.temporal_applied === true ? ' (applied to the query)' : ' (not applied to the query)'), 'an-muted'));
      if (s.status !== 'ready') li.append(el('div', STATUS[s.status] + ': ' + s.reasons.join(' '), 'an-muted'));
      ol.append(li);
    });
    if (p.status === 'unavailable') box.append(el('p', 'Cannot run on this data.', 'an-muted'));
    else if (p.status === 'partial') box.append(el('p', 'Steps that are not in the data are skipped and reported; the rest run.', 'an-muted'));
    box.append(ol, button);
    return box;
  }

  function draw(d) {
    const parts = [el('p', 'AI-suggested by ' + d.provider + ' ' + d.model + ', codes not verified against a terminology server. For ' +
      (d.diagnosis.display || d.diagnosis.code) + ' · ' + (d.diagnosis.typed ? 'typed term, not matched to your data: runs cover all patients' : plural(d.diagnosis.patients, 'patient')) + (d.cohort ? ' · cohort ' + d.cohort.name : '') + '.', 'an-muted')];
    const all = [...d.elements, ...d.pathways], can = all.filter(x => x.status !== 'unavailable').length;
    parts.push(el('p', plural(all.length, 'suggestion') + ': ' + can + ' can run on this data, ' + (all.length - can) + ' not in this data (shown, but cannot be run).', 'an-muted'));
    parts.push(el('h4', 'Elements'), ...(d.elements.length ? d.elements.map(elementCard) : [el('p', 'No usable element was suggested.', 'an-muted')]));
    parts.push(el('h4', 'Pathways'), ...(d.pathways.length ? d.pathways.map(pathwayCard) : [el('p', 'No usable pathway was suggested.', 'an-muted')]));
    if (d.droppedCount) {
      const more = el('details'), ul = el('ul');
      d.dropped.forEach(x => ul.append(el('li', x.what + ' ' + x.name + ': ' + x.reason)));
      more.append(el('summary', plural(d.droppedCount, 'suggestion') + ' left out because a check failed', 'an-muted'), ul);
      parts.push(more);
    }
    $('cxResults').replaceChildren(...parts);
  }

  async function suggest() {
    if (busy || !$('cxDx').value) return;
    const picked = JSON.parse($('cxDx').value);
    clear();
    const mine = version;
    busy = true; buttons(); say('info', 'Asking the model (this can take a minute)…');
    try {
      let d = await api('/api/ai/context/suggest', { ...picked, batchId: batch() });
      const id = d.jobId;
      for (let waited = 0; !d.done; waited += 3) {
        if (mine !== version) break;
        if (waited > 600) throw new Error('No answer after 10 minutes: try a faster model in AI settings.');
        await new Promise(r => setTimeout(r, 3000));
        say('info', 'Asking the model… ' + (waited + 3) + ' s');
        d = await api('/api/ai/context/suggest/' + encodeURIComponent(id));
      }
      if (mine === version) { const x = d.diagnosis; dx = { system: x.system, code: x.code, kind: x.kind, typed: x.typed, display: x.display }; draw(d); say('success', 'Choose an element or a pathway to run.'); }
    } catch (e) { if (mine === version) say('error', e.message); }
    busy = false; buttons();
  }

  async function run(what, name) {
    if (busy || !dx) return;
    const mine = version, population = batch();
    busy = true; buttons(); say('info', 'Running ' + name + '…');
    try {
      const d = await api('/api/context/run', { suggestion: { diagnosis: dx, ...what }, batchId: population, drilldown: $('cxDrill').checked });
      if (mine === version) {
        const failed = d.runs.filter(r => r.error), ok = d.runs.filter(r => !r.error);
        // Output lists the newest first: added backwards, the steps read in their order
        ok.slice().reverse().forEach(r => CioOutput.addRun(r, { scopeKey: d.cohort ? '' : population, tag: 'context: ' + name }));
        const text = plural(ok.length, 'result') + ' added to Output below.' + (failed.length ? ' Not run: ' + failed.map(r => r.template_id + ' (' + r.error + ')').join('; ') : '');
        say(failed.length ? 'error' : 'success', text);
      }
    } catch (e) { if (mine === version) say('error', e.message); }
    busy = false; buttons();
  }

  function refresh() {
    clear();
    diagnoses = []; loaded = false; listing++;
    $('cxDx').replaceChildren(); $('cxCount').textContent = '';
    buttons();
    if ($('cxPanel').open) loadDiagnoses();
  }

  $('cxPanel').addEventListener('toggle', () => { if ($('cxPanel').open && !loaded) loadDiagnoses(); });
  $('cxSearch').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(loadDiagnoses, 300); });
  $('cxDx').addEventListener('change', clear);
  $('cxSuggest').addEventListener('click', suggest);
  document.addEventListener('population-changed', refresh);
  $('cqBatch').addEventListener('change', refresh);
  buttons();
})();
