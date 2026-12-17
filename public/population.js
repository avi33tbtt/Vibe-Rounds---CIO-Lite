'use strict';
// Population / batch: the one picker for the Analytics tab (#cqBatch). Its value is '' (everything), 'group:<base>' or a batch name.
// Follows the population section of VibeRounds-Clinical-Analytics-App (index.html). Data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const sel = $('cqBatch'), box = $('popDetails');
  let shown = 0;   // only the latest details request may draw
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => { $('popStatus').className = 'status-output ' + kind; $('popStatus').textContent = text; };
  const num = n => Number(n).toLocaleString();

  async function api(url) {
    const r = await fetch(url);
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  function clear() { shown++; box.replaceChildren(); say('', ''); }
  let last = '';   // the patient explorer follows the picker, however it changed
  const label = () => { if (sel.value !== last) { last = sel.value; document.dispatchEvent(new CustomEvent('population-changed')); }
    $('popDelete').disabled = !sel.value; $('popSummary').textContent = sel.value ? '(' + sel.options[sel.selectedIndex].text + ')' : '(all batches)'; };

  async function refresh() {
    const keep = sel.value;
    try {
      const d = await api('/api/population/overview');
      const option = (text, value, o) => new Option(text + ' · ' + num(o.Patients) + ' patients', value);
      const nodes = [new Option('All batches', '')];
      const group = (title, list) => { if (!list.length) return; const g = el('optgroup'); g.label = title; g.append(...list); nodes.push(g); };
      // A group of one batch is the same patients as the batch, so only real groups are listed
      group('Batch groups', d.groups.filter(g => g.batches.length > 1).map(g => option(g.baseName + ' (' + g.batches.length + ' batches)', 'group:' + g.baseName, g.overview)));
      group('Batches', d.batches.map(b => option(b.batchId, b.batchId, b.overview)));
      sel.replaceChildren(...nodes);
      sel.value = keep;
      if (sel.selectedIndex < 0) { sel.value = ''; clear(); }
      label();
      document.dispatchEvent(new CustomEvent('populations-loaded'));
    } catch (e) { say('error', 'Population list unavailable: ' + e.message); }
  }

  function table(heads, rows) {
    const t = el('table'), head = el('tr'), wrap = el('div', undefined, 'table-wrap');
    heads.forEach(h => head.append(el('th', h)));
    t.append(head);
    rows.forEach(r => { const tr = el('tr'); r.forEach(v => tr.append(el('td', String(v)))); t.append(tr); });
    wrap.append(t);
    return wrap;
  }

  function draw(d) {
    const a = d.age, title = s => s[0].toUpperCase() + s.slice(1);
    const parts = [el('p', num(d.total_patients) + ' patients from ' + d.source_batches.join(', '))];
    parts.push(el('p', (a.with_birth_date ? 'Age: average ' + a.avg_age + ', median ' + a.median_age : 'No birth dates') +
      (a.missing_birth_date ? ' · ' + num(a.missing_birth_date) + ' without a birth date' : '') + ' · ' + num(d.race_data_patients) + ' with race data', 'an-muted'));
    parts.push(table(['Gender', 'Patients'], d.gender.map(g => [g.value, num(g.count)])));
    parts.push(table(['Records', 'Count', 'Patients with any'], Object.entries(d.counts).map(([k, c]) => [title(k), num(c.records), num(c.patients)])));
    [['Top condition code', d.top_conditions], ['Top observation code', d.top_observations]].forEach(([h, list]) => {
      if (list.length) parts.push(table([h, 'Records'], list.map(r => [r.code === null ? '(no code)' : r.code, num(r.count)])));
    });
    box.replaceChildren(...parts);
  }

  async function view() {
    const btn = $('popView');
    clear();
    const mine = shown;
    btn.disabled = true;
    say('info', 'Reading the population…');
    try {
      const d = await api('/api/population/details?population=' + encodeURIComponent(sel.value));
      if (mine === shown) { draw(d); say('', ''); }
    } catch (e) { if (mine === shown) say('error', e.message); }
    btn.disabled = false;
  }

  async function remove() {
    const value = sel.value, btn = $('popDelete');
    if (!value) return;
    const group = value.startsWith('group:'), name = group ? value.slice(6) : value;
    if (!window.confirm((group ? 'Delete the whole batch group "' + name + '" and every batch in it?' : 'Delete batch "' + name + '"?') +
      '\nAll its patients and records are removed. This cannot be undone.')) return;
    clear();
    btn.disabled = true;
    say('info', 'Deleting…');
    try {
      const r = await fetch((group ? '/api/batch-groups/' : '/api/batches/') + encodeURIComponent(name), { method: 'DELETE' });
      if (r.status === 401) { location.href = '/login'; return; }
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
      sel.value = '';
      await refresh();
      say('success', 'Deleted: ' + d.deleted.join(', '));
    } catch (e) { say('error', e.message); label(); }
  }

  // Shown only to those who may import (the server checks again)
  fetch('/api/auth/me').then(r => r.json()).then(d => {
    const p = (d.success && d.user.permissions) || [];
    $('popDelete').hidden = !(p.includes('*') || p.includes('data:import'));
  }).catch(() => {});

  $('popDelete').addEventListener('click', remove);
  $('popView').addEventListener('click', view);
  $('popAll').addEventListener('click', () => { sel.value = ''; clear(); label(); });
  sel.addEventListener('change', () => { clear(); label(); });
  // Read the list again on each visit to the tab, so new imports show up
  document.querySelector('.tab[data-tab="tab5"]').addEventListener('click', refresh);
  window.CioPopulation = { refresh };
  refresh();
})();
