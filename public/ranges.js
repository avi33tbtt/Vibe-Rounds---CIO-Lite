// Reference ranges tab (R01d): list the ranges (yours first, then the demo defaults), add / edit / delete, reset to default, the two switches.
// Taken from VibeRounds-Clinical-Analytics-App (index.html, Reference ranges screen, commit 433ff95). The reviewer is the signed-in person (set by the server).
// Talks to /api/lab-ranges, /api/lab-ranges/settings, /api/overrides and /api/lab-units. Every piece of text from the server is set with textContent.
// window.vrRanges(fresh) gives other screens the ranges in the shape LabRanges.resolveRange() wants.
// CSV download, preview and import are at the end of the tab. Self-test (jsdom or none): node public/ranges.js --selftest
(function () {
  'use strict';
  const isNode = typeof document === 'undefined';
  const keyOf = r => [r.code, String(r.unit || '').toLowerCase(), r.sex || '', r.ageMin === null || r.ageMin === undefined ? '' : r.ageMin, r.ageMax === null || r.ageMax === undefined ? '' : r.ageMax].join('|');
  const show = v => (v === null || v === undefined ? '–' : String(v));

  // Reviewer ranges first, then the demo defaults; a default replaced by a reviewer range is dimmed, and all defaults are dimmed when switched off.
  function buildRows(ranges, seed, useDemo) {
    const rv = ranges.map(r => Object.assign({}, r, { k: keyOf(r) })), have = new Set(rv.map(r => r.k));
    const sd = seed.map(r => Object.assign({}, r, { k: keyOf(r), overridden: have.has(keyOf(r)) }));
    const seedKeys = new Set(sd.map(r => r.k));
    rv.forEach(r => { r.hasDefault = seedKeys.has(r.k); });
    const by = (a, b) => String(a.name).localeCompare(String(b.name)) || String(a.unit).localeCompare(String(b.unit)) || (a.sex ? 1 : 0) - (b.sex ? 1 : 0);
    return rv.sort(by).concat((useDemo ? sd : sd.map(r => Object.assign(r, { off: true }))).sort(by));
  }
  if (isNode) { module.exports = { keyOf, buildRows }; if (process.argv.includes('--selftest')) selftest(); return; }

  const $ = id => document.getElementById(id), LR = window.LabRanges;
  if (!$('rrList') || !LR) return;
  const S = { ranges: [], seed: [], useDemo: true, useConvert: false, editId: null, note: 'demo default, not clinician reviewed', ok: false, rows: [] };
  const el = (tag, text, attrs) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  const clear = n => { while (n.firstChild) n.removeChild(n.firstChild); };

  function status(msg, kind) { const s = $('rrStatus'); s.textContent = msg || ''; s.className = 'status-output' + (kind ? ' ' + kind : ''); }
  async function api(url, opts) {
    const r = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' }, cache: 'no-store' }, opts || {}));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }
  function load() {
    return api('/api/lab-ranges').then(j => {
      S.ranges = j.ranges; S.seed = j.seed; S.useDemo = j.useDemo; S.useConvert = j.useConvert === true; S.note = j.note || S.note; S.ok = true;
      $('rrDemo').checked = S.useDemo; $('rrConv').checked = S.useConvert; $('rrDemoNote').textContent = '(' + S.note + ')'; fillCodes(); render(); return j;
    }).catch(e => { status('Could not load reference ranges: ' + e.message, 'error'); throw e; });
  }
  window.vrRanges = async function (fresh) {
    if (fresh || !S.ok) { try { await load(); } catch (e) { return { reviewer: [], useDemo: true, failed: true }; } }
    return { reviewer: S.ranges.map(r => ({ code: r.code, unit: r.unit, low: r.low, high: r.high, sex: r.sex, ageMin: r.ageMin, ageMax: r.ageMax })), useDemo: S.useDemo, useConvert: S.useConvert === true };
  };

  function fillCodes() {
    const seen = new Map(); S.seed.forEach(r => seen.set(r.code, r.name)); S.ranges.forEach(r => seen.set(r.code, r.name));
    const dl = $('rrCodes'); clear(dl); seen.forEach((n, v) => { const o = el('option', n); o.value = v; dl.appendChild(o); });
  }
  function render() {
    const box = $('rrList'); clear(box);
    S.rows = buildRows(S.ranges, S.seed, S.useDemo);
    if (!S.rows.length) { box.appendChild(el('p', 'No ranges yet.', { class: 'an-muted' })); return; }
    const t = el('table'), hr = t.createTHead().insertRow(), tb = t.createTBody();
    ['Test', 'Unit', 'Applies to', 'Low', 'High', 'Source', ''].forEach(h => hr.appendChild(el('th', h)));
    S.rows.forEach((r, i) => {
      const isRv = r.source === 'reviewer', tr = tb.insertRow();
      if (r.overridden || r.off) tr.style.opacity = '.55';
      const test = tr.insertCell(); test.textContent = r.name; test.appendChild(el('br')); test.appendChild(el('span', r.code, { class: 'an-muted' }));
      tr.insertCell().textContent = r.unit || '–'; tr.insertCell().textContent = LR.describe(r); tr.insertCell().textContent = show(r.low); tr.insertCell().textContent = show(r.high);
      const src = tr.insertCell();
      if (isRv) { src.textContent = 'reviewer' + (r.reviewedBy ? ' · ' + r.reviewedBy : ''); if (r.note) { src.appendChild(el('br')); src.appendChild(el('span', r.note, { class: 'an-muted' })); } }
      else { src.textContent = 'demo default'; src.appendChild(el('br')); src.appendChild(el('span', S.note + (r.overridden ? '; replaced by your range' : '') + (r.off ? '; switched off' : ''), { class: 'an-muted' })); }
      const act = tr.insertCell(); act.style.whiteSpace = 'nowrap';
      const btn = (label, a) => { const b = el('button', label, { type: 'button', 'data-act': a, 'data-i': String(i), class: 'btn-small' }); act.appendChild(b); act.appendChild(document.createTextNode(' ')); };
      if (isRv) { btn('Edit', 'edit'); btn(r.hasDefault ? 'Reset to default' : 'Delete', 'del'); } else btn('Override', 'override');
    });
    box.appendChild(t);
    box.appendChild(el('p', S.ranges.length + ' of your ranges and ' + S.seed.length + ' demo defaults. Low is below the low limit, High is above the high limit; a value equal to a limit is normal.', { class: 'an-muted' }));
  }
  function setForm(r, title, cancellable) {
    $('rrFormTitle').textContent = title; $('rrCode').value = r.code || ''; $('rrUnit').value = r.unit || ''; $('rrSex').value = r.sex || '';
    const v = x => (x === null || x === undefined ? '' : x);
    $('rrAgeMin').value = v(r.ageMin); $('rrAgeMax').value = v(r.ageMax); $('rrLow').value = v(r.low); $('rrHigh').value = v(r.high); $('rrNote').value = r.note || '';
    $('rrCancel').hidden = !cancellable; if ($('rrCode').scrollIntoView) $('rrCode').scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (r.code) loadUnits(r.code);
  }
  function clearForm() { S.editId = null; setForm({}, 'Add range'); }
  async function loadUnits(code) {
    const dl = $('rrUnits');
    try {
      const j = await api('/api/lab-units?code=' + encodeURIComponent(code)), set = new Set(j.units);
      S.seed.filter(r => r.code === code).forEach(r => set.add(r.unit)); S.ranges.filter(r => r.code === code && r.unit).forEach(r => set.add(r.unit));
      clear(dl); set.forEach(u => { const o = el('option'); o.value = u; dl.appendChild(o); });
      if (!$('rrUnit').value && j.units.length === 1) $('rrUnit').value = j.units[0];
    } catch (e) { clear(dl); }
  }
  const numOrNull = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
  async function save() {
    const code = $('rrCode').value.trim();
    const f = { code, unit: $('rrUnit').value.trim(), low: numOrNull('rrLow'), high: numOrNull('rrHigh'), sex: $('rrSex').value, ageMin: numOrNull('rrAgeMin'), ageMax: numOrNull('rrAgeMax') };
    const v = LR.validateRange(f);
    if (!v.ok) return status(v.errors.join('; '), 'error');
    const body = { kind: 'lab_limit', decision: 'edited', key: code, unit: f.unit };
    if (f.sex) body.sex = f.sex; if (f.ageMin !== null) body.age_min = f.ageMin; if (f.ageMax !== null) body.age_max = f.ageMax;
    if (f.low !== null) body.abnormal_low = f.low; if (f.high !== null) body.abnormal_high = f.high; const note = $('rrNote').value.trim(); if (note) body.note = note;
    try {
      const j = await api('/api/overrides', { method: 'POST', body: JSON.stringify(body) });
      if (S.editId && j.override && j.override.id !== S.editId) await api('/api/overrides/' + S.editId, { method: 'DELETE' });   // the edit changed unit, sex or age: it made a new row, so remove the old one
      status('Saved.', 'success'); clearForm(); await load();
    } catch (e) { status('Not saved: ' + e.message, 'error'); }
  }
  $('rrSave').addEventListener('click', save);
  $('rrCancel').addEventListener('click', () => { clearForm(); status(''); });
  $('rrCode').addEventListener('change', () => { const k = $('rrCode').value.trim(); if (/^[A-Za-z0-9._:-]{1,100}$/.test(k)) loadUnits(k); });
  $('rrList').addEventListener('click', async ev => {
    const b = ev.target.closest('button[data-act]'); if (!b) return; const r = S.rows[Number(b.dataset.i)]; if (!r) return;
    if (b.dataset.act === 'edit') { S.editId = r.id; setForm(r, 'Edit range (saved as a new row if unit, sex or age change)', true); }
    else if (b.dataset.act === 'override') { S.editId = null; setForm(r, 'Override demo range (your range replaces it)', true); }
    else if (b.dataset.act === 'del') {
      if (!window.confirm((r.hasDefault ? 'Reset to the demo default for ' : 'Delete the range for ') + r.name + ' (' + LR.describe(r) + ', ' + (r.unit || 'no unit') + ')?')) return;
      try { await api('/api/overrides/' + r.id, { method: 'DELETE' }); status(r.hasDefault ? 'Reset to the demo default.' : 'Deleted.', 'success'); await load(); } catch (e) { status('Not deleted: ' + e.message, 'error'); }
    }
  });
  $('rrDemo').addEventListener('change', async () => {
    const on = $('rrDemo').checked;
    try { const j = await api('/api/lab-ranges/settings', { method: 'POST', body: JSON.stringify({ useDemo: on }) }); S.useDemo = j.useDemo; status(on ? 'Demo defaults are on.' : 'Demo defaults are off: results with no other range are shown without a flag.', 'success'); render(); }
    catch (e) { $('rrDemo').checked = !on; status('Could not change the switch: ' + e.message, 'error'); }
  });
  $('rrConv').addEventListener('change', async () => {   // unit conversion changes how results are judged, never the values shown
    const on = $('rrConv').checked;
    try { const j = await api('/api/lab-ranges/settings', { method: 'POST', body: JSON.stringify({ useConvert: on }) }); S.useConvert = j.useConvert === true; status(on ? 'Unit conversion is on: a result in the other unit is converted to the range unit for judging only.' : 'Unit conversion is off: a result in a different unit from the range is not judged.', 'success'); }
    catch (e) { $('rrConv').checked = !on; status('Could not change the switch: ' + e.message, 'error'); }
  });
  // CSV export and import. The preview is a table built with textContent; the same text is sent again with save:true only after every row was valid.
  let impText = null;
  const impMsg = (t, kind) => { const m = $('rrImpMsg'); m.textContent = t || ''; m.className = 'status-output' + (kind ? ' ' + kind : ''); };
  async function exportCsv(withDemo) {
    impMsg('Preparing the file...');
    try {
      const r = await fetch('/api/lab-ranges/export.csv' + (withDemo ? '?demo=1' : ''), { cache: 'no-store' });
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || ('HTTP ' + r.status)); }
      const url = URL.createObjectURL(new Blob([await r.text()], { type: 'text/csv' })), a = document.createElement('a');
      a.href = url; a.download = 'reference-ranges.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      impMsg('Downloaded.', 'success');
    } catch (e) { impMsg(e.message, 'error'); }
  }
  function showPreview(rows) {
    const out = $('rrImpOut'); clear(out);
    if (!rows || !rows.length) return;
    const t = el('table'), head = t.createTHead().insertRow(), body = t.createTBody();
    ['Line', 'Code', 'Unit', 'Applies to', 'Low', 'High', 'Result'].forEach(h => head.appendChild(el('th', h)));
    for (const r of rows) {
      const v = r.value || {}, tr = body.insertRow();
      [r.line, v.code, v.unit, r.appliesTo || '', v.low, v.high, r.ok ? (r.action === 'replace' ? 'will replace your existing range' : 'new range') : 'invalid: ' + r.errors.join('; ')].forEach((x, i) => {
        const td = tr.insertCell(); td.textContent = x === null || x === undefined ? '' : String(x); if (i === 6 && !r.ok) td.style.color = 'var(--danger)';
      });
    }
    out.appendChild(t);
  }
  async function previewCsv() {
    const f = $('rrFile').files && $('rrFile').files[0]; $('rrImpSave').disabled = true; impText = null;
    if (!f) return impMsg('Choose a CSV file first.', 'error');
    if (f.size > 1000000) return impMsg('That file is too large (limit 1 MB).', 'error');
    impMsg('Checking...');
    try {
      const text = await f.text(), j = await api('/api/lab-ranges/import', { method: 'POST', body: JSON.stringify({ csv: text, save: false }) }), s = j.summary;
      showPreview(j.rows);
      if (s.invalid) impMsg(s.invalid + ' of ' + s.rows + ' rows are invalid. Fix the file and preview again: nothing can be saved until every row is valid.', 'error');
      else { impText = text; $('rrImpSave').disabled = false; impMsg(s.rows + ' rows are valid: ' + s.add + ' new, ' + s.replace + ' replacing an existing range. Press Save all rows to keep them.'); }
    } catch (e) { showPreview([]); impMsg(e.message, 'error'); }
  }
  async function saveCsv() {
    if (impText === null) return;
    $('rrImpSave').disabled = true; impMsg('Saving...');
    try {
      const j = await api('/api/lab-ranges/import', { method: 'POST', body: JSON.stringify({ csv: impText, save: true }) });
      impText = null; showPreview([]); $('rrFile').value = ''; impMsg('Saved ' + j.summary.valid + ' ranges (' + j.summary.add + ' new, ' + j.summary.replace + ' replaced).', 'success'); await load();
    } catch (e) { $('rrImpSave').disabled = false; impMsg('Not saved: ' + e.message, 'error'); }
  }
  $('rrExport').addEventListener('click', () => exportCsv(false)); $('rrExportDemo').addEventListener('click', () => exportCsv(true));
  $('rrPreview').addEventListener('click', previewCsv); $('rrImpSave').addEventListener('click', saveCsv);
  $('rrFile').addEventListener('change', () => { $('rrImpSave').disabled = true; impText = null; showPreview([]); impMsg(''); });
  const tab = document.querySelector('.tab[data-tab="tab6"]'); if (tab) tab.addEventListener('click', () => load().catch(() => {}));
  try { if (localStorage.getItem('activeTab') === 'tab6') load().catch(() => {}); } catch (e) {}

  window.__rr = { S, load, render, status };   // for tests
})();

function selftest() {
  const assert = require('assert'), { keyOf, buildRows } = module.exports;
  const seed = [{ code: '718-7', name: 'Hemoglobin', unit: 'g/dL', low: 12, high: 17.5, sex: null, ageMin: null, ageMax: null, source: 'demo default' }, { code: '2339-0', name: 'Glucose', unit: 'mg/dL', low: 70, high: 99, sex: null, ageMin: null, ageMax: null, source: 'demo default' }];
  const rv = [{ id: 1, code: '718-7', name: 'Hemoglobin', unit: 'g/dL', low: 11, high: 15, sex: null, ageMin: null, ageMax: null, source: 'reviewer' }, { id: 2, code: '718-7', name: 'Hemoglobin', unit: 'g/dL', low: 13, high: 17, sex: 'M', ageMin: 18, ageMax: null, source: 'reviewer' }];
  assert.strictEqual(keyOf(rv[0]), keyOf(seed[0])); assert.notStrictEqual(keyOf(rv[1]), keyOf(rv[0]));
  let rows = buildRows(rv, seed, true);
  assert.deepStrictEqual(rows.map(r => r.source), ['reviewer', 'reviewer', 'demo default', 'demo default']);
  assert.ok(rows[0].hasDefault && !rows[1].hasDefault, 'only the general range replaces a default (Reset vs Delete)');
  assert.ok(rows.find(r => r.code === '718-7' && r.source === 'demo default').overridden && !rows.find(r => r.code === '2339-0').overridden);
  rows = buildRows([], seed, false); assert.ok(rows.every(r => r.off), 'defaults dimmed when switched off');
  console.log('ranges.js selftest ok');
}
