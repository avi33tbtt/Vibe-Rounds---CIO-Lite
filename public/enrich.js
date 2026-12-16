'use strict';
// Code enrichment panel (C01e, C01f): load uncoded strings, propose codes, review them, reviewer versus AI agreement.
// Follows #anEnrich of VibeRounds-Clinical-Analytics-App (index.html, commit 433ff95). Data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const S = { domain: 'dx', rows: [], busy: false };
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const say = (kind, text) => { $('enStatus').className = 'status-output ' + kind; $('enStatus').textContent = text; };
  const num = n => Number(n).toLocaleString();

  async function api(method, url, body) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }
  // One action at a time, so a slow reply cannot overwrite a newer one
  async function run(what, work) {
    if (S.busy) return;
    S.busy = true; $('anEnrich').querySelectorAll('button, #enDomain').forEach(b => { b.disabled = true; });
    try { say('', what + '…'); await work(); }
    catch (e) { say('error', what + ' failed: ' + e.message); }
    S.busy = false; $('anEnrich').querySelectorAll('button, #enDomain').forEach(b => { b.disabled = false; });
  }

  const candidates = async strings => (await api('POST', '/api/enrichment/candidates', { domain: S.domain, strings })).results;
  const eligible = e => !!(e && e.status === 'proposed' && e.code && e.assertion === 'confirmed' && e.confidence >= 0.5);
  const ticked = () => S.rows.filter(r => r.tick && r.tick.checked);
  const count = () => { $('enSelCount').textContent = ticked().length; };

  // The stored code is listed first when it is not among the candidates
  function options(row, cands) {
    const e = row.data.enrichment;
    row.cands = e && e.code && !cands.some(c => c.code === e.code) ? [{ code: e.code, display: e.display || e.code }, ...cands] : cands;
    row.pick.replaceChildren(new Option('- choose a code -', ''), ...row.cands.map(c => new Option(c.display + ' · ' + c.code, c.code)));
    row.pick.value = (e && e.code) || '';
  }

  function draw(row) {
    const d = row.data, e = d.enrichment;
    row.tick = el('input', { type: 'checkbox', disabled: !eligible(e), title: 'Only proposed, confirmed rows with a code can be bulk approved', onchange: count });
    row.pick = el('select');
    const find = el('input', { placeholder: 'search a code' }), own = el('input', { placeholder: 'own code' }), name = el('input', { placeholder: 'name of the code' });
    row.assert = el('select', {}, ...['confirmed', 'suspected', 'negated'].map(a => new Option(a, a)));
    row.assert.value = (e && e.assertion) || 'confirmed';
    const button = (text, onclick) => el('button', { type: 'button', textContent: text, onclick });
    const search = () => find.value.trim() && run('Searching', async () => {
      const found = (await candidates([find.value.trim()]))[0];
      options(row, (found && found.candidates) || []); row.pick.value = '';
      say('', row.cands.length ? 'Pick a code from the list.' : 'No code found.');
    });
    const decide = (action, code, display) => run('Saving', async () => {
      const body = { action, assertion: row.assert.value };
      if (action === 'edit') Object.assign(body, { code, display });
      const saved = (await api('PUT', '/api/enrichment/' + S.domain + '/' + encodeURIComponent(d.text_key), body)).row;
      d.enrichment = { ...saved, confidence: saved.confidence === null ? null : Number(saved.confidence) };
      const old = row.tr, cands = row.cands;
      old.replaceWith(draw(row)); options(row, cands); count();
      say('success', 'Saved: ' + d.text_key + ' is ' + saved.status + '.');
      await meter();
    });
    // Approve keeps the stored proposal; any other choice is saved as the reviewer's own (edit)
    const approve = () => {
      const c = row.cands.find(x => x.code === row.pick.value);
      if (!c) return say('error', 'Choose a code first.');
      decide(e && e.code === c.code ? 'approve' : 'edit', c.code, c.display);
    };
    row.tr = el('tr', {}, ...[
      [row.tick], [d.text_key], [num(d.records)], [num(d.patients)],
      [row.pick, el('div', {}, find, button('Find', search)),
        el('details', {}, el('summary', { textContent: 'None fit? Enter my own code' }), own, name,
          button('Use my code', () => own.value.trim() && name.value.trim() ? decide('edit', own.value.trim(), name.value.trim()) : say('error', 'Enter both the code and its name.')))],
      [e && e.confidence !== null ? Math.round(e.confidence * 100) + '%' : '-'], [row.assert], [(e && e.status) || 'no decision'],
      [button('Approve', approve), button('Reject', () => decide('reject'))]
    ].map(kids => el('td', {}, ...kids)));
    return row.tr;
  }

  const query = limit => new URLSearchParams({ domain: S.domain, only: 'uncoded', limit, population: $('cqBatch').value });
  function showMeter(t) {
    $('enMeter').textContent = !t.records ? '' : num(t.records) + ' records: ' + t.pct_by_source + '% coded by source, ' + t.pct_by_enrichment +
      '% by approved enrichment, ' + t.pct_still_uncoded + '% still uncoded (' + num(t.uncoded_strings) + ' distinct strings).';
  }
  const meter = async () => showMeter((await api('GET', '/api/enrichment/coverage?' + query(1))).totals);

  function clear() { S.rows = []; $('enTable').replaceChildren(); $('enMeter').textContent = ''; say('', ''); count(); }

  async function load() {
    clear(); S.domain = $('enDomain').value;
    const d = await api('GET', '/api/enrichment/coverage?' + query($('enLimit').value));
    showMeter(d.totals);
    const found = {};
    for (let i = 0; i < d.strings.length; i += 100) {
      (await candidates(d.strings.slice(i, i + 100).map(s => s.text_key))).forEach(x => { found[x.text_key] = x.candidates; });
    }
    S.rows = d.strings.map(data => ({ data }));
    if (!S.rows.length) return say('', 'No uncoded strings in this domain for the selected population.');
    const head = el('tr', {}, ...['', 'String', 'Records', 'Patients', 'Code', 'AI conf.', 'Assertion', 'Status', ''].map(h => el('th', { textContent: h })));
    $('enTable').replaceChildren(el('table', {}, head, ...S.rows.map(row => { const tr = draw(row); options(row, found[row.data.text_key] || []); return tr; })));
    say('', S.rows.length + ' strings, most frequent first' + (d.truncated ? ' (more exist: raise "Show").' : '.'));
  }

  $('enLoad').onclick = () => run('Loading', load);
  $('enPropose').onclick = () => run('Proposing codes', async () => {
    S.domain = $('enDomain').value;
    const r = await api('POST', '/api/enrichment/propose', { domain: S.domain, topN: Number($('enTopN').value), population: $('cqBatch').value });
    await load();
    say(r.stopped ? 'error' : 'success', (r.stopped ? 'Stopped early: ' + r.stopped + ' ' : '') + r.counts.stored + ' stored for review, ' + r.counts.picked + ' with a code.');
  });
  $('enTick').onclick = () => {
    const min = Number($('enMinConf').value);
    if (!(min >= 0.5 && min <= 1)) return say('error', 'Confidence must be from 0.5 to 1.');
    S.rows.forEach(r => { r.tick.checked = eligible(r.data.enrichment) && r.data.enrichment.confidence >= min; });
    count(); say('', ticked().length + ' rows ticked. Untick any you do not want, then press Approve selected.');
  };
  // Approves the stored proposals of the ticked rows only
  $('enBulk').onclick = () => {
    const strings = ticked().map(r => r.data.text_key);
    if (!strings.length) return say('error', 'Tick some rows first.');
    run('Approving', async () => {
      const r = await api('POST', '/api/enrichment/bulk-approve', { domain: S.domain, minConfidence: 0.5, strings });
      await load(); say('success', r.approved + ' approved.');
    });
  };
  // ---- reviewer versus AI agreement (C01f)
  const BAND = { 'ge_0.9': '90% or more', '0.7_0.9': '70% to under 90%', 'lt_0.7': 'under 70%', no_pick: 'the AI gave no code' };
  const OUTCOME = { changed: 'changed the code', rejected: 'rejected the code', filled: 'AI had none; reviewer coded it' };
  const pct = v => (v === null ? '–' : v + '%');
  const grid = (heads, rows) => el('table', {}, el('tr', {}, ...heads.map(h => el('th', { textContent: h }))),
    ...rows.map(r => el('tr', {}, ...r.map(v => el('td', { textContent: String(v) })))));
  const note = text => el('p', { className: 'an-muted', textContent: text });

  function drawAgreement(a) {
    const t = a.totals, x = a.excluded;
    const left = 'Not counted: ' + num(x.bulk_approved) + ' bulk-approved, ' + num(x.awaiting_review) + ' waiting for review' +
      (x.pick_not_recorded ? ', ' + num(x.pick_not_recorded) + ' decided without a recorded AI pick' : '') + '.';
    if (!t.reviewed) return $('enAgree').replaceChildren(note('No AI proposal has been decided one by one yet' + (a.domain === 'all' ? '. ' : ' in this domain. ') + left));
    const parts = [
      el('p', { textContent: pct(t.agreement_pct) + ' agreement over ' + num(t.reviewed) + (t.reviewed === 1 ? ' string' : ' strings') + ' decided one by one: ' + num(t.agree) + ' kept, ' + num(t.both_none) +
        ' left uncoded by both, ' + num(t.changed) + ' changed, ' + num(t.rejected) + ' rejected, ' + num(t.filled) + ' coded by the reviewer. ' + num(t.assertion_changed) + ' had the assertion changed.' }),
      grid(['AI confidence', 'Reviewed', 'Agreed', 'Changed', 'Rejected', 'Coded by reviewer', 'Agreement'],
        a.by_confidence.filter(b => b.reviewed).map(b => [BAND[b.band], b.reviewed, b.agreed, b.changed, b.rejected, b.filled, pct(b.agreement_pct)]))
    ];
    if (a.by_domain.length > 1) parts.push(grid(['Domain', 'Reviewed', 'Agreed', 'Agreement'],
      a.by_domain.map(d => [$('enDomain').querySelector('[value="' + d.domain + '"]').text, d.reviewed, d.agreed, pct(d.agreement_pct)])));
    if (a.disagreements.length) parts.push(el('details', {}, el('summary', { textContent: 'Differences (' + a.disagreements.length + ' shown), most confident AI picks first' }),
      grid(['String', 'Outcome', 'AI chose', 'Reviewer'], a.disagreements.map(r => [r.text_key, OUTCOME[r.outcome],
        r.llm_code ? (r.llm_display || '') + ' · ' + r.llm_code : '–', r.outcome === 'rejected' ? 'no code' : (r.final_display || '') + ' · ' + (r.final_code || '')]))));
    parts.push(note(left + ' A high rate on a small sample is a weak guide.'));
    $('enAgree').replaceChildren(...parts);
  }
  const agreement = domain => run('Loading the agreement report', async () => {
    $('enAgree').replaceChildren();
    drawAgreement(await api('GET', '/api/enrichment/agreement?' + new URLSearchParams({ domain, list: '50' })));
    say('', '');
  });
  $('enAgreeBtn').onclick = () => agreement($('enDomain').value);
  $('enAgreeAll').onclick = () => agreement('all');

  $('enDomain').onchange = () => { $('enAgree').replaceChildren(); clear(); };
  document.addEventListener('population-changed', clear);
})();
