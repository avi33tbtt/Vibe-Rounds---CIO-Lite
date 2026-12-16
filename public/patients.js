'use strict';
// Patient data explorer (E01b): search and page through the patients of the chosen population, open one record.
// Follows #anExplorer of VibeRounds-Clinical-Analytics-App (index.html, commit 433ff95). public/explorer.js is something else
// (the file explorer of the Import data tab). Patient data is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => { $('peStatus').className = 'status-output ' + kind; $('peStatus').textContent = text; };
  const num = n => Number(n).toLocaleString();
  const dash = v => (v === null || v === undefined || v === '' ? '–' : v);
  const day = d => d || 'undated';
  const PE = { offset: 0, limit: 25, total: 0, list: 0, open: 0, rec: null, tab: 'overview', view: 'grouped', abnOnly: false, loaded: false, row: null };
  const INACTIVE = new Set(['resolved', 'inactive', 'remission', 'remitted', 'abated', 'completed', 'stopped', 'ended', 'finished', 'discontinued', 'cancelled', 'canceled', 'not-taken', 'entered-in-error', 'refuted']);
  const isActive = s => !INACTIVE.has(String(s || '').toLowerCase().trim());   // a missing or unknown status counts as active
  const FLAGS = { high: '▲ high', low: '▼ low', abnormal: '! abnormal' };
  const byDate = (a, b) => (a.date || a.start || '9999').localeCompare(b.date || b.start || '9999');

  async function api(path, params) {
    const r = await fetch(path + '?' + params, { cache: 'no-store' });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  function table(heads, rows) {
    const wrap = el('div', null, 'table-wrap'), t = el('table'), head = el('tr');
    heads.forEach(h => head.append(el('th', h)));
    t.append(head);
    rows.forEach(r => {
      const tr = el('tr');
      if (r.group) { const td = el('td', r.group, 'pe-group'); td.colSpan = heads.length; tr.append(td); }
      else r.forEach(v => { const td = el('td'); if (v instanceof Node) td.append(v); else td.textContent = dash(v); tr.append(td); });
      t.append(tr);
    });
    wrap.append(t);
    return wrap;
  }
  const none = what => el('p', 'No ' + what + ' imported for this patient.', 'an-muted');

  // ---- record ------------------------------------------------------------------------------------------------
  function close(focusBack) {
    PE.open++; PE.rec = null;
    $('peDetail').hidden = true; $('peDetail').replaceChildren();
    if (focusBack && PE.row && PE.row.isConnected) PE.row.focus();
  }

  // Conditions and medications: active first (each group in date order), or one list in date order
  function statusList(items, heads, row) {
    const sorted = items.slice().sort(byDate);
    let rows = sorted.map(row);
    if (PE.view === 'grouped') {
      rows = [];
      [['Active', sorted.filter(x => isActive(x.status))], ['Resolved / not active', sorted.filter(x => !isActive(x.status))]]
        .forEach(([title, list]) => { if (list.length) rows.push({ group: title + ' (' + list.length + ')' }, ...list.map(row)); });
    }
    const bar = el('div', null, 'pe-tabs');
    bar.append(el('span', 'View:', 'an-muted'));
    [['grouped', 'Active first'], ['time', 'Time order only']].forEach(([k, l]) => bar.append(tabButton(l, PE.view === k, () => { PE.view = k; draw(); }, 'view-' + k)));
    return [bar, table(heads, rows)];
  }

  function labValue(x) {
    const text = x.value === null ? dash(x.textValue) : x.value + (x.unit ? ' ' + x.unit : '');
    return el('span', text + (FLAGS[x.flag] ? ' ' + FLAGS[x.flag] : ''), FLAGS[x.flag] ? 'pe-flag-' + x.flag : '');
  }

  const TABS = [
    ['overview', 'Overview', r => {
      const p = r.patient, out = [table(['Field', 'Value'], [['Patient id', p.id], ['Name', p.name], ['Gender', p.gender], ['Born', p.birth_date], ['Age', p.age === null ? null : p.age + ' (as of ' + p.as_of + ')']])];
      [['Active conditions', r.conditions, 'Onset'], ['Active medications', r.medications, 'Prescribed']].forEach(([title, list, when]) => {
        const act = list.filter(x => isActive(x.status)).sort(byDate);
        out.push(el('h4', title + ' (' + act.length + ')'));
        out.push(act.length ? table([when, 'Name', 'Code'], act.map(x => [day(x.date), x.display, x.code])) : el('p', 'None recorded.', 'an-muted'));
      });
      return out;
    }],
    ['conditions', 'Conditions', r => (r.conditions.length ? statusList(r.conditions, ['Onset', 'Condition', 'Code', 'Status', 'Resolved', 'Narrative'],
      x => [day(x.date), x.display, x.code, x.status, x.resolved_date, x.note]) : [none('conditions')])],
    ['medications', 'Medications', r => (r.medications.length ? statusList(r.medications, ['Prescribed', 'Medication', 'Code', 'Status', 'Ends / ended', 'Dosage'],
      x => [day(x.date), x.display, x.code, x.status, x.end_date, x.dosage]) : [none('medications')])],
    ['labs', 'Labs / vitals', r => {
      if (!r.labs.length) return [none('labs or vitals')];
      const abnormal = r.labs.filter(x => FLAGS[x.flag]), list = (PE.abnOnly ? abnormal : r.labs).slice().sort((a, b) => a.display.localeCompare(b.display) || byDate(a, b));
      const label = el('label', null, 'pe-check'), box = el('input');
      box.type = 'checkbox'; box.checked = PE.abnOnly; box.id = 'peAbn';
      box.addEventListener('change', () => { PE.abnOnly = box.checked; draw(); $('peAbn').focus(); });
      label.append(box, ' abnormal results only (' + abnormal.length + ' of ' + r.labs.length + ' results)');
      return [label, list.length ? table(['Test', 'Date', 'Result', 'Code'], list.map(x => [x.display, day(x.date), labValue(x), x.code])) : none('abnormal results'),
        el('p', 'Flags come from the result’s own H/L flag, its reference range, or the limit in the demo terminology dictionary (not clinician reviewed).', 'an-muted')];
    }],
    ['procedures', 'Procedures', r => (r.procedures.length ? [table(['Date', 'Procedure', 'Code', 'Narrative'], r.procedures.map(x => [day(x.date), x.display, x.code, x.note]))] : [none('procedures')])],
    ['encounters', 'Encounters', r => (r.encounters.length ? [table(['Start', 'End', 'Class', 'Type', 'Reason', 'Status'], r.encounters.map(x => [day(x.start), x.end, x.class, x.type, x.reason, x.status]))] : [none('encounters')])],
    ['other', 'Allergies & vaccines', r => [
      el('h4', 'Allergies'), r.allergies.length ? table(['Substance', 'Reaction', 'Severity'], r.allergies.map(x => [x.substance, x.reaction, x.severity])) : none('allergies'),
      el('h4', 'Vaccines'), r.immunizations.length ? table(['Date', 'Vaccine', 'Code'], r.immunizations.map(x => [day(x.date), x.display || x.code, x.code])) : none('vaccines')]],
    ['raw', 'Raw FHIR', r => [el('p', 'FHIR Patient resource as imported.', 'an-muted'), el('pre', JSON.stringify(r.patient.resource, null, 2), 'pe-raw')]]
  ];

  function tabButton(label, on, click, key) {
    const b = el('button', label, 'pe-tab' + (on ? ' on' : ''));
    b.type = 'button'; b.dataset.key = key; b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => { click(); const again = $('peDetail').querySelector('[data-key="' + key + '"]'); if (again) again.focus(); });
    return b;
  }

  function draw() {
    const r = PE.rec, p = r.patient, head = el('div', null, 'pe-head'), title = el('div'), shut = el('button', 'Close');
    title.append(el('h3', p.name || p.id), el('div', (p.name ? 'id ' + p.id + ' · ' : '') + (p.gender || 'gender unknown') + ' · ' +
      (p.age === null ? 'age unknown' : p.age + ' years') + ' · born ' + (p.birth_date || 'unknown'), 'an-muted'));
    shut.type = 'button'; shut.addEventListener('click', () => close(true));
    head.append(title, shut);
    const chips = el('div');
    [['conditions', 'conditions'], ['medications', 'medications'], ['labs', 'labs / vitals'], ['procedures', 'procedures'], ['encounters', 'encounters'], ['allergies', 'allergies'], ['immunizations', 'vaccines']]
      .forEach(([k, l]) => chips.append(el('span', r.counts[k] + (r.truncated[k] ? '+' : '') + ' ' + l, 'pe-chip')));
    const tabs = el('div', null, 'pe-tabs');
    TABS.forEach(([k, l]) => tabs.append(tabButton(l, PE.tab === k, () => { PE.tab = k; draw(); }, 'tab-' + k)));
    const cut = Object.keys(r.truncated);
    $('peDetail').replaceChildren(head, chips, ...(cut.length ? [el('p', 'Showing only the first 1,000 records of: ' + cut.join(', ') + '.', 'an-muted')] : []),
      tabs, ...TABS.find(t => t[0] === PE.tab)[2](r));
  }

  async function open(id, row) {
    close(false);
    const mine = PE.open, box = $('peDetail');
    PE.row = row; box.hidden = false;
    box.replaceChildren(el('p', 'Loading ' + id + '…', 'an-muted'));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const r = await api('/api/explorer/patient', new URLSearchParams({ id, population: $('cqBatch').value }));
      if (mine !== PE.open) return;
      Object.assign(PE, { rec: r, tab: 'overview', abnOnly: false });
      draw();
    } catch (e) { if (mine === PE.open) box.replaceChildren(el('p', 'Error: ' + e.message, 'status-output error')); }
  }

  // ---- list ---------------------------------------------------------------------------------------------------
  function clearList() { $('peList').replaceChildren(); $('pePager').hidden = true; }

  function drawList(r) {
    if (!r.patients.length) { $('peList').replaceChildren(el('p', 'No patients match these filters.', 'an-muted')); $('pePager').hidden = true; return; }
    const wrap = table(['Patient', 'Gender', 'Age', 'Born', 'Conditions', 'Medications', 'Labs / vitals', 'Procedures', 'Encounters'],
      r.patients.map(p => {
        const who = el('button', p.id, 'pe-id'), cell = el('span');
        who.type = 'button'; cell.append(who);
        if (p.name) cell.append(el('div', p.name, 'an-muted'));
        return [cell, p.gender, p.age, p.birthDate, p.conditions, p.medications, p.labs, p.procedures, p.encounters];
      }));
    wrap.querySelectorAll('tr').forEach((tr, i) => {
      if (!i) return;
      const id = r.patients[i - 1].id;
      tr.className = 'pe-row';
      tr.addEventListener('click', () => open(id, tr.querySelector('button')));
    });
    $('peList').replaceChildren(wrap, el('p', 'Conditions and medications count distinct codes; the others count records. Click a row to open the patient.', 'an-muted'));
    const to = r.offset + r.patients.length;
    $('pePageInfo').textContent = num(r.offset + 1) + '–' + num(to) + ' of ' + num(r.total);
    $('pePrev').disabled = r.offset <= 0; $('peNext').disabled = to >= r.total; $('pePager').hidden = false;
  }

  // The filters as last searched, so that paging does not pick up edits that were not searched
  let filters = {};
  async function load(offset) {
    const mine = ++PE.list;
    PE.loaded = true;
    say('info', 'Loading patients…');
    $('pePrev').disabled = $('peNext').disabled = true;
    try {
      const r = await api('/api/explorer/patients', new URLSearchParams({ ...filters, limit: PE.limit, offset }));
      if (mine !== PE.list) return;
      // The list got shorter (a delete elsewhere): go back to the first page
      if (!r.patients.length && r.total && offset) return load(0);
      PE.offset = offset; PE.total = r.total;
      drawList(r);
      const s = r.scope;
      say('success', num(r.total) + ' matching · ' + num(s.patients) + ' patients in ' + (s.batches.length === 1 ? 'batch ' + s.batches[0] : s.batches.length + ' batches') + ' · as of ' + s.asOf);
    } catch (e) { if (mine === PE.list) { clearList(); say('error', 'Error: ' + e.message); } }
  }

  function search() {
    close(false);
    filters = { population: $('cqBatch').value, q: $('peQ').value.trim(), concept: $('peConcept').value.trim(), gender: $('peGender').value,
      ageMin: $('peAgeMin').value, ageMax: $('peAgeMax').value, sort: $('peSort').value };
    PE.limit = Number($('peLimit').value) || 25;
    load(0);
  }

  $('peForm').addEventListener('submit', e => { e.preventDefault(); search(); });
  $('peClear').addEventListener('click', () => { $('peForm').reset(); search(); });
  $('pePrev').addEventListener('click', () => { close(false); load(Math.max(0, PE.offset - PE.limit)); });
  $('peNext').addEventListener('click', () => { close(false); load(PE.offset + PE.limit); });
  $('anExplorer').addEventListener('toggle', () => { if ($('anExplorer').open && !PE.loaded) search(); });
  // Another population: drop what is on screen, and reload now if the section is open
  document.addEventListener('population-changed', () => {
    PE.list++; PE.loaded = false; close(false); clearList(); say('', '');
    if ($('anExplorer').open) search();
  });
})();
