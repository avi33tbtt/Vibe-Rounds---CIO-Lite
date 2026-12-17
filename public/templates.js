'use strict';
// Analytics templates on the Analytics tab: pick a ready-made question, set its values, see the English question and the SQL
// change together, run it. Controls are built from the template's parameter schema (routes-templates.js), one kind of control
// per parameter type: value (lists from the data), concept (searchable picker), integer / number, boolean, choice (group by,
// statistics), period (last N days / months / years, or from-to dates). Lists come from GET /api/templates/options and are
// loaded again, with the choices kept, when the population or the active cohort changes. The page sends a specification,
// never SQL. The result goes to the Output section. Data text is only ever set with textContent.
// The same panel serves Visualization templates: CioTemplatePanel({ prefix, base, save, tag }) is mounted once per section,
// on element ids that start with its prefix. save = the section has "Your templates".
window.CioTemplatePanel = function (config) {
  const stubs = {};
  // ids written as tp… belong to this panel; a section without saving has no save controls, so those are stand-ins
  const $ = id => { const real = id.replace(/^tp/, config.prefix); return document.getElementById(real) || stubs[real] || (stubs[real] = document.createElement('input')); };
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => { $('tpStatus').className = 'status-output ' + kind; $('tpStatus').textContent = text; };
  // which option list fills a "value" parameter (a rule can name its own with `source`)
  const SOURCES = { gender: 'gender-values', encounter_type: 'encounter-types', unit: 'observation-units', severity: 'allergy-severities', payer_type: 'payer-types' };
  const FALLBACK = { gender: ['female', 'male', 'other', 'unknown'] };   // used only when the list cannot be loaded
  const CONCEPT_LIMIT = 20;
  let template = null, picked = 0, latest = 0, refreshed = 0, timer = null, running = false, ready = false;
  const BADGES = { ready: 'Ready', partial: 'Partial data', unavailable: 'Not available' };
  let catalogue = [], category = '', chosenId = '', built = false, saved = {}, loads = 0;
  let mine = [], opened = null, saving = false, checks = 0;
  let lists = {}, range = null, getters = {}, dropped = '', dependents = {}, afterBuild = [];

  async function api(url, body, method) {
    const r = await fetch(url, { cache: 'no-store', ...(method ? { method } : {}), ...(body ? { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }
  const optionsUrl = (type, extra) => '/api/templates/options?type=' + encodeURIComponent(type) + '&batchId=' + encodeURIComponent($('cqBatch').value || '') + (extra || '');
  const setReady = ok => { ready = ok; $('tpRun').disabled = !ok || running; drawSave(); };
  // only settings that pass the preview can be saved
  function drawSave() {
    $('tpSaveRow').hidden = !built;
    $('tpSaveChanges').hidden = !(opened && template && opened.templateId === template.id);
    $('tpSaveNew').disabled = $('tpSaveChanges').disabled = !ready || saving;
  }
  const sourceOf = (key, rule) => rule.source || SOURCES[key] || null;
  const labelOf = (key, rule) => rule.label || key;

  // ---- option lists for the chosen population ----
  async function loadLists() {
    lists = {}; range = null;
    if (!template) return;
    const jobs = [];
    Object.entries(template.params).forEach(([key, rule]) => {
      const type = rule.type === 'value' && !rule.for ? sourceOf(key, rule) : null;   // a list that follows another control is loaded by that control
      if (type && !jobs.some(j => j.type === type)) jobs.push({ type, run: api(optionsUrl(type)).then(d => { lists[type] = d.items; }) });
      if (rule.type === 'period' && !jobs.some(j => j.type === 'range')) jobs.push({ type: 'range', run: api(optionsUrl('available-date-range')).then(d => { range = d; }) });
    });
    const out = await Promise.allSettled(jobs.map(j => j.run));
    const failed = out.find(o => o.status === 'rejected');
    if (failed) dropped = 'Some lists could not be loaded: ' + failed.reason.message;
  }

  // ---- controls: each registers a getter that returns the parameter's current value (undefined = not set) ----
  // one value (a unit): a drop-down. With rule.for = the key of a concept control, the list is the values recorded for that
  // concept (the units of the chosen test) and is loaded again when that concept changes; one possible value is chosen for you
  function singleValueControl(key, rule, initial) {
    const type = sourceOf(key, rule), l = el('label', labelOf(key, rule)), sel = el('select'), note = el('span', undefined, 'an-muted');
    l.append(sel, note);
    let seq = 0;
    const fill = (items, keep) => {
      sel.replaceChildren(new Option('', ''), ...items.map(i => new Option(i.value + (i.patients !== undefined ? ' (' + i.patients + ')' : ''), i.value)));
      sel.value = items.some(i => i.value === keep) ? keep : (items.length === 1 ? items[0].value : '');
    };
    if (initial !== undefined) { sel.append(new Option('', ''), new Option(initial, initial)); sel.value = initial; }
    if (!rule.for) fill((type && lists[type]) || [], initial);
    else {
      const enc = encodeURIComponent;
      const reload = async () => {
        const mine = ++seq, c = getters[rule.for] && getters[rule.for](), before = sel.value;
        if (!c) { fill([], ''); note.textContent = 'Choose a test first.'; if (before) later(); return; }
        note.textContent = 'Loading…';
        try {
          const d = await api(optionsUrl(type, '&code=' + enc(c.code) + (c.system ? '&system=' + enc(c.system) : '')));
          if (mine !== seq) return;
          fill(d.items, before);
          note.textContent = d.items.length ? '' : 'No unit is recorded for this test.';
          if (sel.value !== before) { later(); if (before) dropped = 'Not recorded for this test, removed: ' + before + '.'; }
        } catch (e) { if (mine === seq) note.textContent = 'Could not load the units: ' + e.message; }
      };
      (dependents[rule.for] = dependents[rule.for] || []).push(reload);
      afterBuild.push(reload);
    }
    getters[key] = () => sel.value || undefined;
    return l;
  }

  function valueControl(key, rule, initial) {
    if (!rule.multi) return singleValueControl(key, rule, initial);
    const type = sourceOf(key, rule), loaded = type ? lists[type] : null;
    const items = loaded ? loaded.map(i => ({ value: i.value, patients: i.patients })) : (FALLBACK[key] || []).map(v => ({ value: v }));
    const set = el('fieldset', undefined, 'btn-row tp-values');
    set.append(el('legend', labelOf(key, rule)));
    if (!items.length) set.append(el('span', type ? 'No values in this population.' : 'This kind of value cannot be set here yet.', 'an-muted'));
    const have = new Set(items.map(i => i.value)), want = new Set(initial || []);
    const missing = [...want].filter(v => !have.has(v));
    if (missing.length) dropped = 'Not in this population, removed: ' + missing.join(', ') + '.';
    const boxes = items.map(i => {
      const l = el('label', undefined, 'check'), c = el('input');
      c.type = 'checkbox'; c.value = i.value; c.checked = want.has(i.value);
      l.append(c, ' ' + i.value + (i.patients !== undefined ? ' (' + i.patients + ')' : ''));
      set.append(l);
      return c;
    });
    if (items.length) set.append(el('span', 'none ticked = all', 'an-muted'));
    getters[key] = () => { const v = boxes.filter(c => c.checked).map(c => c.value); return v.length ? v : undefined; };
    return set;
  }

  function numberControl(key, rule, initial) {
    const l = el('label', labelOf(key, rule)), i = el('input');
    i.type = 'number'; i.dataset.label = labelOf(key, rule); i.step = rule.type === 'integer' ? '1' : 'any';
    if (rule.min !== undefined) i.min = rule.min;
    if (rule.max !== undefined) i.max = rule.max;
    if (initial !== undefined) i.value = initial;
    l.append(i);
    getters[key] = () => i.value === '' ? undefined : Number(i.value);
    return l;
  }

  function booleanControl(key, rule, initial) {
    const l = el('label', undefined, 'check'), c = el('input');
    c.type = 'checkbox'; c.checked = initial !== undefined ? initial === true : rule.default === true;
    l.append(c, ' ' + labelOf(key, rule));
    getters[key] = () => c.checked || rule.default === true ? c.checked : undefined;
    return l;
  }

  function choiceControl(key, rule, initial) {
    const name = o => (rule.labels && rule.labels[o]) || o;
    if (rule.multi) {
      const set = el('fieldset', undefined, 'btn-row');
      set.append(el('legend', labelOf(key, rule)));
      const want = new Set(initial || rule.default || []);
      const boxes = rule.options.map(o => {
        const l = el('label', undefined, 'check'), c = el('input');
        c.type = 'checkbox'; c.value = o; c.checked = want.has(o);
        l.append(c, ' ' + name(o)); set.append(l);
        return c;
      });
      // the order ticked is the order of the list, as the options are declared
      getters[key] = () => { const v = boxes.filter(c => c.checked).map(c => c.value); return v.length ? v : undefined; };
      return set;
    }
    const l = el('label', labelOf(key, rule)), s = el('select');
    s.append(new Option('', ''));
    rule.options.forEach(o => s.append(new Option(name(o), o)));
    s.value = initial !== undefined ? initial : (rule.default !== undefined ? rule.default : '');
    l.append(s);
    getters[key] = () => s.value || undefined;
    return l;
  }

  function periodControl(key, rule, initial) {
    const box = el('div', undefined, 'tp-period'), kind = el('select'), n = el('input'), unit = el('select'), from = el('input'), to = el('input');
    box.append(el('strong', labelOf(key, rule)));
    // a required period has no "Any time": the server would put the default back
    initial = initial || rule.default;
    [...(rule.required ? [] : [['', 'Any time']]), ['relative', 'Last …'], ['absolute', 'Between dates']].forEach(([v, t]) => kind.append(new Option(t, v)));
    n.type = 'number'; n.min = 1; n.max = 1200; n.step = 1; n.dataset.label = labelOf(key, rule); n.placeholder = 'N';
    [['month', 'months'], ['day', 'days'], ['year', 'years']].forEach(([v, t]) => unit.append(new Option(t, v)));
    from.type = 'date'; to.type = 'date';
    const rel = el('span', undefined, 'btn-row'), abs = el('span', undefined, 'btn-row');
    rel.append(n, unit); abs.append(from, to);
    const show = () => { rel.hidden = kind.value !== 'relative'; abs.hidden = kind.value !== 'absolute'; };
    if (initial && initial.kind === 'relative') { kind.value = 'relative'; n.value = initial.value; unit.value = initial.unit; }
    else if (initial && initial.kind === 'absolute') { kind.value = 'absolute'; from.value = initial.from || ''; to.value = initial.to || ''; }
    show();
    kind.addEventListener('change', show);
    box.append(kind, rel, abs);
    if (range && range.from) box.append(el('p', 'Clinical dates run from ' + range.from + ' to ' + range.to + '. "Last …" counts back from ' + range.asOf + ', the latest date in the data.', 'an-muted'));
    getters[key] = () => kind.value === 'relative' ? { kind: 'relative', value: n.value === '' ? null : Number(n.value), unit: unit.value }
      : kind.value === 'absolute' ? { kind: 'absolute', from: from.value, to: to.value } : undefined;
    return box;
  }

  // a search box over the concepts the population has; the choice is the system + code (the name is for people)
  function conceptControl(key, rule, initial) {
    const box = el('div', undefined, 'tp-picker'), chosen = new Map();
    const id = c => JSON.stringify([c.system, c.code]);
    (rule.multi ? initial || [] : initial ? [initial] : []).forEach(c => chosen.set(id(c), c));
    const max = rule.multi ? (rule.max || 20) : 1;
    const chips = el('div', undefined, 'tp-chips'), results = el('div', undefined, 'tp-results'), hint = el('p', undefined, 'an-muted'), input = el('input');
    box.append(el('strong', labelOf(key, rule)), chips, input, hint, results);
    input.type = 'search'; input.dataset.search = '1'; input.placeholder = 'Search by name or code…';
    input.setAttribute('aria-label', 'Search ' + labelOf(key, rule));
    const type = rule.domain + '-concepts';
    let seq = 0, wait = null;

    const drawChips = () => {
      chips.replaceChildren(...[...chosen.values()].map(c => {
        const b = el('button', (c.display || c.code) + ' ✕', 'tp-chip');
        b.type = 'button'; b.title = (c.system || 'no code system') + ' ' + c.code; b.setAttribute('aria-label', 'Remove ' + (c.display || c.code));
        b.addEventListener('click', () => { chosen.delete(id(c)); drawChips(); changed(); later(); });
        return b;
      }));
    };
    const add = c => {
      if (chosen.has(id(c))) return;
      if (chosen.size >= max) { if (max > 1) { hint.textContent = 'At most ' + max + ' can be chosen.'; return; } chosen.clear(); }
      chosen.set(id(c), { domain: rule.domain, system: c.system, code: c.code, display: c.display });
      drawChips(); changed(); later();
    };
    const changed = () => (dependents[key] || []).forEach(f => f());
    async function search() {
      const mine = ++seq;
      hint.textContent = 'Searching…';
      try {
        const d = await api(optionsUrl(type, '&limit=' + CONCEPT_LIMIT + '&q=' + encodeURIComponent(input.value.trim())));
        if (mine !== seq) return;
        hint.textContent = d.items.length ? (d.truncated ? 'Most common first; type to narrow the list.' : '') : 'No match in this population.';
        results.replaceChildren(...d.items.map(c => {
          const b = el('button', undefined, 'tp-result');
          b.type = 'button';
          b.append(el('span', c.display || '(no name)'), el('span', ' ' + c.code + (c.system ? ' · ' + c.system.split('/').pop() : '') + ' · ' + c.patients + ' patients', 'an-muted'));
          b.addEventListener('click', () => add(c));
          return b;
        }));
      } catch (e) { if (mine === seq) { results.replaceChildren(); hint.textContent = 'Could not search: ' + e.message; } }
    }
    if (!/^(diagnosis|observation|medication|procedure|immunization)$/.test(String(rule.domain))) {
      input.disabled = true; hint.textContent = 'A list of ' + rule.domain + ' concepts is not available yet.';
    } else {
      input.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 250); });
      input.addEventListener('focus', () => { if (!results.children.length) search(); });
    }
    drawChips();
    getters[key] = () => rule.multi ? (chosen.size ? [...chosen.values()] : undefined) : (chosen.size ? [...chosen.values()][0] : undefined);
    return box;
  }

  // one patient, found with the Patient data explorer's search (same population and active cohort)
  function patientControl(key, rule, initial) {
    const box = el('div', undefined, 'tp-picker'), chips = el('div', undefined, 'tp-chips'), input = el('input'), hint = el('p', undefined, 'an-muted'), results = el('div', undefined, 'tp-results');
    let chosen = initial, seq = 0, wait = null;
    input.type = 'search'; input.dataset.search = '1'; input.placeholder = 'Search by patient id or name…';
    input.setAttribute('aria-label', 'Search ' + labelOf(key, rule));
    box.append(el('strong', labelOf(key, rule)), chips, input, hint, results);
    const draw = () => {
      chips.replaceChildren();
      if (!chosen) return;
      const b = el('button', chosen + ' ✕', 'tp-chip');
      b.type = 'button'; b.setAttribute('aria-label', 'Remove patient ' + chosen);
      b.addEventListener('click', () => { chosen = undefined; draw(); later(); });
      chips.append(b);
    };
    async function search() {
      const mine = ++seq;
      hint.textContent = 'Searching…';
      try {
        const d = await api('/api/explorer/patients?limit=10&population=' + encodeURIComponent($('cqBatch').value || '') + '&q=' + encodeURIComponent(input.value.trim()));
        if (mine !== seq) return;
        hint.textContent = d.patients.length ? (d.total > d.patients.length ? 'First ' + d.patients.length + ' of ' + d.total + '; type to narrow the list.' : '') : 'No patient matches.';
        results.replaceChildren(...d.patients.map(p => {
          const b = el('button', [p.id, p.name, p.gender, p.age === null ? '' : 'age ' + p.age].filter(Boolean).join(' · '), 'tp-result');
          b.type = 'button';
          b.addEventListener('click', () => { chosen = p.id; draw(); later(); });
          return b;
        }));
      } catch (e) { if (mine === seq) { results.replaceChildren(); hint.textContent = 'Could not search: ' + e.message; } }
    }
    input.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 250); });
    input.addEventListener('focus', () => { if (!results.children.length) search(); });
    draw();
    getters[key] = () => chosen;
    return box;
  }

  function control(key, rule, initial) {
    if (rule.type === 'patient') return patientControl(key, rule, initial);
    if (rule.type === 'value') return valueControl(key, rule, initial);
    if (rule.type === 'integer' || rule.type === 'number') return numberControl(key, rule, initial);
    if (rule.type === 'boolean') return booleanControl(key, rule, initial);
    if (rule.type === 'choice') return choiceControl(key, rule, initial);
    if (rule.type === 'period') return periodControl(key, rule, initial);
    if (rule.type === 'concept') return conceptControl(key, rule, initial);
    return el('p', labelOf(key, rule) + ': this kind of value cannot be set here yet.', 'an-muted');
  }

  function build(keep) {
    getters = {}; dependents = {}; afterBuild = [];
    $('tpControls').replaceChildren(...Object.entries(template.params).map(([k, rule]) => control(k, rule, keep[k])));
    afterBuild.forEach(f => f());   // lists that follow another control, now that every control exists
  }

  function parameters() {
    const out = {};
    Object.keys(template.params).forEach(key => { const v = getters[key] && getters[key](); if (v !== undefined) out[key] = v; });
    return out;
  }

  const spec = () => ({ spec_version: '1.0', template_id: template.id, template_version: template.version,
    parameters: parameters(), scope: { batch_id: $('cqBatch').value || null } });

  function clearPreview() { $('tpEnglish').textContent = ''; $('tpSql').textContent = ''; $('tpValues').textContent = ''; $('tpPreview').hidden = true; }

  async function preview() {
    clearTimeout(timer);
    if (!template || !built) return;
    const mine = ++latest;
    setReady(false);
    // a number box holding text reads as empty: it must not be dropped silently
    const badNumber = [...$('tpControls').querySelectorAll('input[type=number]')].find(i => i.validity.badInput);
    if (badNumber) { clearPreview(); return say('error', (badNumber.dataset.label || 'The value') + ' must be a number.'); }
    try {
      const d = await api(config.base + '/preview', { spec: spec() });
      if (mine !== latest) return;
      if (d.errors.length) { clearPreview(); return say('error', d.errors.map(e => e.message + ' (' + e.path.replace('parameters.', '') + ')').join(' ')); }
      $('tpEnglish').textContent = d.english;
      $('tpSql').textContent = d.sql;
      $('tpValues').textContent = d.values.length ? 'Values: ' + d.values.map((v, i) => '$' + (i + 1) + ' = ' + JSON.stringify(v)).join(' · ') : 'No values to fill in.';
      $('tpPreview').hidden = false;
      const notes = [dropped, ...d.warnings].filter(Boolean).join(' ');
      say(notes ? 'info' : '', notes);
      setReady(true);
    } catch (e) { if (mine === latest) { clearPreview(); say('error', e.message); } }
  }
  const later = () => { latest++; dropped = ''; setReady(false); clearTimeout(timer); timer = setTimeout(preview, 300); };

  // ---- the library: search, categories, status badges; purpose and limitations before the controls ----
  const badge = t => el('span', BADGES[t.status] || t.status, 'tp-badge ' + t.status);
  const entry = id => catalogue.find(t => t.id === id);

  function drawLibrary() {
    const words = $('tpSearch').value.toLowerCase().split(/\s+/).filter(Boolean);
    const found = catalogue.filter(t => {
      const text = [t.title, t.category, t.description, t.question, ...t.needs].join(' ').toLowerCase();
      return (!category || t.category === category) && words.every(w => text.includes(w));
    });
    $('tpCats').replaceChildren(...['', ...new Set(catalogue.map(t => t.category))].map(c => {
      const b = el('button', c || 'All', 'tp-cat');
      b.type = 'button'; b.setAttribute('aria-pressed', String(c === category));
      b.addEventListener('click', () => { category = c; drawLibrary(); $('tpCats').querySelector('[aria-pressed=true]').focus(); });
      return b;
    }));
    $('tpCount').textContent = found.length ? found.length + ' of ' + catalogue.length + ' templates' : 'No template matches. Try another word or choose All.';
    $('tpList').replaceChildren(...found.map(t => {
      const b = el('button', undefined, 'tp-item'), head = el('span', undefined, 'tp-item-head');
      b.type = 'button'; b.dataset.id = t.id; b.setAttribute('aria-pressed', String(t.id === chosenId));
      head.append(el('strong', t.title), badge(t));
      b.append(head, el('span', t.question), el('span', t.category + '. Needs: ' + t.needs.join(', ') + '.', 'an-muted'));
      b.addEventListener('click', () => pick(t.id));
      return b;
    }));
  }

  function drawAbout() {
    const t = entry(chosenId), box = $('tpAbout');
    box.hidden = !t;
    if (!t) return box.replaceChildren();
    const head = el('h3', t.title + ' '), limits = el('ul');
    head.append(badge(t));
    limits.append(...t.limitations.map(x => el('li', x)));
    box.replaceChildren(head, el('p', t.description), ...(t.reasons.length ? [el('p', t.reasons.join(' '), 'tp-why')] : []), el('strong', 'Limitations'), limits);
  }

  // controls are built only for a template this population can run
  async function configure() {
    const mine = ++refreshed, mineTemplate = template, t = entry(chosenId);
    latest++; setReady(false); dropped = '';
    if (built) saved = parameters();
    if (!mineTemplate || !t) return;
    checkSaved();
    if (t.status === 'unavailable') { built = false; $('tpControls').replaceChildren(); clearPreview(); return say('info', 'Choose another population or template to run one.'); }
    await loadLists();
    if (mine !== refreshed || template !== mineTemplate) return;
    build(saved); built = true;
    preview();
  }

  async function pick(id, from) {
    const mine = ++picked;
    opened = from || null; checks++; $('tpMissing').hidden = true; $('tpTitle').value = from ? from.title : '';
    chosenId = id; refreshed++; latest++; template = null; built = false; saved = from ? from.spec.parameters : {}; dropped = ''; setReady(false); clearPreview(); $('tpControls').replaceChildren(); say('', '');
    drawLibrary(); drawAbout();
    const again = $('tpList').querySelector('[data-id="' + id + '"]');
    if (again) again.focus();
    try {
      const d = await api(config.item + encodeURIComponent(id));
      if (mine !== picked) return;
      template = d.template;
      await configure();
    } catch (e) { if (mine === picked) say('error', e.message); }
  }

  // status depends on the population (and the active cohort)
  async function loadCatalogue() {
    const mine = ++loads;
    try {
      const d = await api(config.list + '?batchId=' + encodeURIComponent($('cqBatch').value || ''));
      if (mine !== loads) return false;
      catalogue = d.templates;
      drawLibrary(); drawAbout();
      return true;
    } catch (e) { if (mine === loads) say('error', 'Templates unavailable: ' + e.message); return false; }
  }

  // the population, or the active cohort, changed: reload statuses and lists, keep the choices
  async function refresh() {
    latest++; setReady(false);
    if (await loadCatalogue()) await configure();
  }

  // ---- your own templates ----
  // which saved values the current data does not have (checked against the saved copy, not the controls)
  async function checkSaved() {
    const seq = ++checks, item = opened, rules = template.params, out = [];
    $('tpMissing').hidden = true;
    if (!item) return;
    if (item.outdated) out.push('The built-in template has changed since this was saved: check every setting.');
    try {
      for (const [key, value] of Object.entries(item.spec.parameters)) {
        const rule = rules[key];
        if (!rule) continue;
        if (rule.type === 'concept') {
          for (const c of [].concat(value)) {
            const d = await api(optionsUrl(rule.domain + '-concepts', '&limit=200&q=' + encodeURIComponent(c.code)));
            if (!d.truncated && !d.items.some(i => i.code === c.code && (i.system || null) === (c.system || null))) out.push((c.display || c.code) + ' is not in this population.');
          }
        } else if (rule.type === 'value') {
          const test = rule.for && item.spec.parameters[rule.for];
          const d = await api(optionsUrl(sourceOf(key, rule), test ? '&code=' + encodeURIComponent(test.code) + (test.system ? '&system=' + encodeURIComponent(test.system) : '') : ''));
          const gone = [].concat(value).filter(v => !d.items.some(i => i.value === v));
          if (gone.length && !d.truncated) out.push(labelOf(key, rule) + ' "' + gone.join(', ') + '" is not in this population, so it is not applied.');
        } else if (rule.type === 'period' && value.kind === 'absolute') {
          const d = await api(optionsUrl('available-date-range'));
          if (d.from && (value.from > d.to || value.to < d.from)) out.push('The saved dates are outside the dates in this population.');
        }
      }
    } catch (e) { out.push('The saved values could not be checked: ' + e.message); }
    if (seq !== checks) return;
    $('tpMissing').textContent = out.join(' ');
    $('tpMissing').hidden = !out.length;
  }

  function drawMine() {
    $('tpMineHead').textContent = 'Your templates (' + mine.length + ')';
    if (!mine.length) return $('tpMineList').replaceChildren(el('p', 'None yet. Choose a template below, set it up, then save it.', 'an-muted'));
    $('tpMineList').replaceChildren(...mine.map(item => {
      const row = el('div', undefined, 'tp-mine-row'), name = el('span'), base = entry(item.templateId);
      name.append(el('strong', item.title), el('span', ' ' + (base ? base.title : 'Built-in template no longer exists') + (item.outdated ? ' (changed since saved)' : ''), 'an-muted'));
      const button = (text, work, off) => {
        const b = el('button', text); b.type = 'button'; b.disabled = !!off; b.setAttribute('aria-label', text + ' ' + item.title);
        b.addEventListener('click', work); return b;
      };
      row.append(name, button('Open', () => pick(item.templateId, item), !base), button('Rename', () => rename(item)), button('Duplicate', () => duplicate(item), item.outdated), button('Delete', () => remove(item)));
      return row;
    }));
  }

  async function loadMine() {
    try { mine = (await api('/api/my-templates')).templates; drawMine(); }
    catch (e) { $('tpMineList').replaceChildren(el('p', 'Your templates are unavailable: ' + e.message, 'tp-why')); }
  }

  // one change at a time, then the list is read again
  async function change(work, done) {
    if (saving) return;
    saving = true; drawSave();
    try { await work(); say('success', done); }
    catch (e) { say('error', e.message); }
    await loadMine();
    saving = false; drawSave();
  }
  const url = item => '/api/my-templates/' + encodeURIComponent(item.id);
  const rename = item => {
    const title = (prompt('New name for this template:', item.title) || '').trim();
    if (title) change(async () => {
      const d = await api(url(item), { title, version: item.version }, 'PUT');
      if (opened && opened.id === item.id) { opened = d.template; $('tpTitle').value = d.template.title; }
    }, 'Renamed.');
  };
  const duplicate = item => change(() => api('/api/my-templates', { title: ('Copy of ' + item.title).slice(0, 80), description: item.description, spec: item.spec }), 'Duplicated.');
  const remove = item => {
    if (confirm('Delete the template "' + item.title + '"?')) change(async () => {
      await api(url(item), undefined, 'DELETE');
      if (opened && opened.id === item.id) { opened = null; checks++; $('tpMissing').hidden = true; }
    }, 'Deleted.');
  };
  function save(asNew) {
    const title = $('tpTitle').value.trim();
    if (!title) { say('error', 'Type a name for your template.'); return $('tpTitle').focus(); }
    if (!asNew && !$('tpMissing').hidden && !confirm('Some saved values are not in this data. Saving keeps only what is set now. Save anyway?')) return;
    const body = { title, spec: spec() };
    change(async () => {
      const d = asNew ? await api('/api/my-templates', body) : await api(url(opened), { ...body, version: opened.version }, 'PUT');
      opened = d.template; checks++; $('tpMissing').hidden = true;
    }, 'Saved "' + title + '" in your templates.');
  }

  async function run() {
    if (!ready || running) return;
    running = true; setReady(ready);
    say('info', 'Running…');
    try {
      const population = $('cqBatch').value;
      const result = await api(config.base + '/run', { spec: spec(), drilldown: $('tpDrill').checked });
      CioOutput.addRun(result, { scopeKey: population, tag: config.tag });
      say('success', [result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') + ' added to Output below.', ...result.warnings].join(' '));
    } catch (e) { say('error', 'Error: ' + e.message); }
    running = false; setReady(ready);
  }

  $('tpSearch').addEventListener('input', drawLibrary);
  $('tpSaveNew').addEventListener('click', () => save(true));
  $('tpSaveChanges').addEventListener('click', () => save(false));
  // typing in a concept search box is not a change to the question
  $('tpControls').addEventListener('input', e => { if (!(e.target.dataset && e.target.dataset.search)) later(); });
  $('tpControls').addEventListener('change', e => { if (e.target.tagName === 'SELECT') later(); });
  $('tpRun').addEventListener('click', run);
  document.addEventListener('population-changed', refresh);
  $('cqBatch').addEventListener('change', refresh);
  setReady(false);
  loadCatalogue().then(() => { if (config.save) loadMine(); });
};
CioTemplatePanel({ prefix: 'tp', base: '/api/templates', list: '/api/templates', item: '/api/templates/', save: true, tag: 'template' });
CioTemplatePanel({ prefix: 'vz', base: '/api/viz', list: '/api/viz/templates', item: '/api/viz/templates/', save: false, tag: 'visualization' });
