'use strict';
// Patient data explorer (E01b, E01c): search and page through the patients of the chosen population, open one record,
// see its timeline and lab trends, download it as JSON.
// Follows #anExplorer of VibeRounds-Clinical-Analytics-App (index.html, commit 433ff95). public/explorer.js is something else
// (the file explorer of the Import data tab). Patient data is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined && text !== null) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => { $('peStatus').className = 'status-output ' + kind; $('peStatus').textContent = text; };
  const num = n => Number(n).toLocaleString();
  const dash = v => (v === null || v === undefined || v === '' ? '–' : v);
  const day = d => d || 'undated';
  const PE = { offset: 0, limit: 25, total: 0, list: 0, open: 0, rec: null, tab: 'overview', view: 'grouped', abnOnly: false, labView: 'trends', loaded: false, row: null };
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

  // ---- reference ranges (R01f) ----------------------------------------------------------------------------------
  // Range and flag per numeric result from lab-ranges.js: range set on the Reference ranges tab, range on the result, the result's
  // own flag, then the demo default, by unit and the patient's sex and age at the result date. A result that none of these can judge
  // keeps the server's flag (the dictionary limit). Follows peRanges of the source (index.html, commit 433ff95).
  const SOURCE_TEXT = { reviewer: 'range from Reference ranges', 'source range': 'lab’s own range', 'source flag': 'flag from the lab', 'demo default': 'demo default, not clinician reviewed' };
  function ageAt(born, date, fallback) {
    const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(born || ''), t = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '');
    if (!b || !t) return fallback;
    const y = t[1] - b[1] - (t[2] + t[3] < b[2] + b[3] ? 1 : 0);
    return y >= 0 ? y : null;
  }
  async function applyRanges(r) {
    const LR = window.LabRanges, R = LR && window.vrRanges ? await window.vrRanges(true) : null;
    if (!R || R.failed) { r.rangesFailed = true; return; }
    const p = r.patient;
    r.labs.forEach(x => {
      if (x.value === null) return;
      const rr = LR.resolveRange({ code: x.code, unit: x.unit, sex: p.gender, ageYears: ageAt(p.birth_date, x.date, p.age), reviewer: R.reviewer,
        sourceLow: x.srcLow, sourceHigh: x.srcHigh, sourceFlag: x.srcFlag, useDemo: R.useDemo, convert: R.useConvert });
      const verdict = LR.judge(x.value, rr, x.unit);
      if (verdict !== 'not judged') x.flag = verdict;
      if (rr.source === 'no range') x.rangeText = rr.unitMismatch ? 'unit differs from the range, not judged' : rr.demographicsMissing ? 'range needs sex or age, not judged' : '';
      else if (rr.source === 'source flag') x.rangeText = SOURCE_TEXT[rr.source];
      else {
        const fmt = v => (v === null ? '' : String(round(v)));
        x.rangeText = [fmt(rr.low) + ' – ' + fmt(rr.high) + (rr.unit ? ' ' + rr.unit : ''), LR.describe(rr), SOURCE_TEXT[rr.source]]
          .concat(rr.convertedFrom ? ['result converted from ' + rr.convertedFrom] : []).join(' · ');
      }
    });
  }

  // ---- timeline: conditions, medications, procedures, encounters, vaccines and abnormal labs by date ---------------
  const CAP = 400;
  function events(r) {
    const ev = [], add = (date, kind, text, more) => ev.push({ date, kind, text, ...more });
    const state = x => (x.status && x.status !== 'active' ? ' (' + x.status + ')' : '');
    r.conditions.forEach(x => add(x.date, 'condition', x.display + state(x) + (x.resolved_date ? ' (resolved ' + x.resolved_date + ')' : ''), { active: isActive(x.status) }));
    r.medications.forEach(x => add(x.date, 'medication', x.display + (x.dosage ? ' – ' + x.dosage : '') + state(x) + (x.end_date ? ' (ends ' + x.end_date + ')' : ''), { active: isActive(x.status) }));
    r.procedures.forEach(x => add(x.date, 'procedure', x.display));
    r.encounters.forEach(x => add(x.start, 'encounter', ([x.type || x.class, x.reason].filter(Boolean).join(': ') || 'Encounter') + (x.end && x.end !== x.start ? ' (until ' + x.end + ')' : '')));
    r.immunizations.forEach(x => add(x.date, 'vaccine', x.display || x.code));
    r.labs.filter(x => FLAGS[x.flag]).forEach(x => add(x.date, 'lab', x.display + ': ' + (x.value === null ? dash(x.textValue) : x.value + ' ' + (x.unit || '')).trim() + ' ' + FLAGS[x.flag], { flag: x.flag }));
    return ev.sort((a, b) => byDate(a, b) || a.kind.localeCompare(b.kind));
  }

  function eventList(list) {
    const out = [];
    let year = null;
    list.slice(0, CAP).forEach(e => {
      const y = e.date ? e.date.slice(0, 4) : 'Undated';
      if (y !== year) { year = y; out.push(el('div', y, 'pe-year')); }
      const row = el('div', null, 'pe-ev');
      row.append(el('span', day(e.date), 'pe-date'), el('span', e.kind, 'pe-kind ' + e.kind), el('span', e.text, e.flag ? 'pe-flag-' + e.flag : ''));
      out.push(row);
    });
    if (list.length > CAP) out.push(el('p', 'Showing the first ' + CAP + ' of ' + list.length + ' events.', 'an-muted'));
    return out;
  }

  function viewBar() {
    const bar = el('div', null, 'pe-tabs');
    bar.append(el('span', 'View:', 'an-muted'));
    [['grouped', 'Active first'], ['time', 'Time order only']].forEach(([k, l]) => bar.append(tabButton(l, PE.view === k, () => { PE.view = k; draw(); }, 'view-' + k)));
    return bar;
  }

  function timeline(r) {
    const ev = events(r);
    if (!ev.length) return [el('p', 'No events imported for this patient.', 'an-muted')];
    let body = eventList(ev);
    if (PE.view === 'grouped') {
      body = [];
      [['Active conditions and medications', ev.filter(e => e.active === true)], ['Resolved / not active conditions and medications', ev.filter(e => e.active === false)],
        ['Other events: procedures, encounters, vaccines, abnormal labs', ev.filter(e => e.active === undefined)]]
        .forEach(([title, list]) => { if (list.length) body.push(el('h4', title + ' (' + list.length + ')'), ...eventList(list)); });
    }
    return [viewBar(), ...body, el('p', 'Normal and unflagged labs are on the Labs / vitals tab.', 'an-muted')];
  }

  // ---- lab trends: one row per test and unit --------------------------------------------------------------------
  const round = v => Math.round(v * 1000) / 1000;
  const svg = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); return e; };
  const COLOURS = { high: '#c62828', low: '#1565c0', abnormal: '#a84b00' };

  // Line over time (evenly spaced when dates are missing), a dot per numeric value coloured by its flag, and the change first -> last
  function trend(points) {
    const pts = points.filter(p => p.value !== null);
    if (pts.length < 2) return el('span', 'needs 2 numeric values', 'an-muted');
    const W = 220, H = 52, pad = 6, vs = pts.map(p => p.value), lo = Math.min(...vs), hi = Math.max(...vs);
    const times = pts.map(p => (p.date ? Date.parse(p.date) : NaN)), t0 = Math.min(...times), t1 = Math.max(...times);
    const dated = times.every(Number.isFinite) && t1 > t0;
    const x = i => pad + (W - 2 * pad) * (dated ? (times[i] - t0) / (t1 - t0) : i / (pts.length - 1));
    const y = v => (hi === lo ? H / 2 : H - pad - (H - 2 * pad) * (v - lo) / (hi - lo));
    const first = vs[0], last = vs[vs.length - 1], d = last - first, pct = first !== 0 ? d / Math.abs(first) * 100 : null;
    const word = Math.abs(pct === null ? d : pct) < 5 ? '→ stable' : d > 0 ? '↑ rising' : '↓ falling';
    const text = word + ' (' + round(first) + ' → ' + round(last) + (pct === null ? '' : ', ' + (d > 0 ? '+' : '') + Math.round(pct) + '%') + ')' + (dated ? '' : ' · spaced evenly');
    const g = svg('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Trend: ' + text });
    g.append(svg('polyline', { fill: 'none', stroke: '#9aa9a1', 'stroke-width': 1.5, points: pts.map((p, i) => x(i).toFixed(1) + ',' + y(p.value).toFixed(1)).join(' ') }));
    pts.forEach((p, i) => {
      const dot = svg('circle', { cx: x(i).toFixed(1), cy: y(p.value).toFixed(1), r: 3, fill: COLOURS[p.flag] || '#62776d' }), tip = svg('title', {});
      tip.textContent = day(p.date) + ': ' + p.value + (FLAGS[p.flag] ? ' ' + FLAGS[p.flag] : '');
      dot.append(tip); g.append(dot);
    });
    const box = el('div');
    box.append(g, el('div', text, 'an-muted'));
    return box;
  }

  function trends(labs, abnOnly) {
    const groups = new Map();
    labs.slice().sort(byDate).forEach(x => {
      const k = JSON.stringify([x.code, x.unit, x.display]);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(x);
    });
    const list = [...groups.values()].map(pts => ({ pts, last: pts[pts.length - 1], abn: pts.filter(p => FLAGS[p.flag]).length }))
      .filter(g => !abnOnly || g.abn).sort((a, b) => b.abn - a.abn || a.last.display.localeCompare(b.last.display));
    if (!list.length) return none('abnormal results');
    return table(['Test', 'Results', 'Latest', 'Range seen', 'Abnormal', 'Trend'], list.map(({ pts, last, abn }) => {
      const vs = pts.map(p => p.value).filter(v => v !== null), latest = el('div');
      latest.append(labValue(last), el('div', day(last.date), 'an-muted'));
      if (last.rangeText) latest.append(el('div', last.rangeText, 'an-muted'));
      return [last.display, pts.length, latest, vs.length ? round(Math.min(...vs)) + ' – ' + round(Math.max(...vs)) : null, abn, trend(pts)];
    }));
  }

  // The record as the server sent it, without the request status
  function download() {
    const a = el('a'), url = URL.createObjectURL(new Blob([JSON.stringify({ ...PE.rec, success: undefined }, null, 2)], { type: 'application/json' }));
    a.href = url; a.download = 'patient_' + String(PE.rec.patient.id).replace(/[^a-zA-Z0-9._-]+/g, '_') + '.json';
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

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
    return [viewBar(), table(heads, rows)];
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
    ['timeline', 'Timeline', timeline],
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
      const views = el('div', null, 'pe-tabs');
      [['trends', 'Trends'], ['results', 'All results']].forEach(([k, l]) => views.append(tabButton(l, PE.labView === k, () => { PE.labView = k; draw(); }, 'lab-' + k)));
      const results = () => (list.length ? table(['Test', 'Date', 'Result', 'Range used', 'Code'], list.map(x => [x.display, day(x.date), labValue(x), x.rangeText, x.code])) : none('abnormal results'));
      return [views, label, PE.labView === 'trends' ? trends(r.labs, PE.abnOnly) : results(),
        el('p', r.rangesFailed ? 'The reference ranges could not be loaded. Flags come from the result’s own H/L flag, its reference range, or the limit in the demo terminology dictionary (not clinician reviewed).'
          : 'Flags use, in order: a range set on the Reference ranges tab (by unit, sex and age), the range on the result, the result’s own H/L flag, the demo default range (not clinician reviewed), then the limit in the demo terminology dictionary. A result in a different unit from the range is not judged, unless unit conversion is on.', 'an-muted')];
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
    const save = el('button', 'Download JSON'), tools = el('div', null, 'run-tools');
    save.type = 'button'; save.addEventListener('click', download);
    tools.append(save, shut);
    head.append(title, tools);
    const chips = el('div');
    [['conditions', 'conditions'], ['medications', 'medications'], ['labs', 'labs / vitals'], ['procedures', 'procedures'], ['encounters', 'encounters'], ['allergies', 'allergies'], ['immunizations', 'vaccines']]
      .forEach(([k, l]) => chips.append(el('span', r.counts[k] + (r.truncated[k] ? '+' : '') + ' ' + l, 'pe-chip')));
    const tabs = el('div', null, 'pe-tabs');
    TABS.forEach(([k, l]) => tabs.append(tabButton(l, PE.tab === k, () => { PE.tab = k; draw(); }, 'tab-' + k)));
    const cut = Object.keys(r.truncated);
    $('peDetail').replaceChildren(head, chips, ...(cut.length ? [el('p', 'Showing only the first 1,000 records of: ' + cut.join(', ') + '.', 'an-muted')] : []),
      tabs, ...TABS.find(t => t[0] === PE.tab)[2](r));
  }

  async function open(id, row, population = $('cqBatch').value) {
    close(false);
    const mine = PE.open, box = $('peDetail');
    PE.row = row; box.hidden = false;
    box.replaceChildren(el('p', 'Loading ' + id + '…', 'an-muted'));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const r = await api('/api/explorer/patient', new URLSearchParams({ id, population }));
      if (mine !== PE.open) return;
      await applyRanges(r);
      if (mine !== PE.open) return;
      Object.assign(PE, { rec: r, tab: 'overview', abnOnly: false, labView: 'trends' });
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

  // Used by the drill-down in Output: open a case in the population its run used
  window.CioExplorer = { open(id, from, population) {
    if (!PE.loaded) search();   // first, because a search closes any open record
    $('anExplorer').open = true;
    open(id, from, population);
  } };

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
