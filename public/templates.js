'use strict';
// Analytics templates on the Analytics tab: pick a ready-made question, set its values, see the English question and the SQL
// change together, run it. Controls are built from the template's parameter schema (routes-templates.js). The page sends a
// specification, never SQL. The result goes to the Output section. Data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (kind, text) => { $('tpStatus').className = 'status-output ' + kind; $('tpStatus').textContent = text; };
  // until the option lists come from the data (T03c)
  const CHOICES = { gender: ['female', 'male', 'other', 'unknown'] };
  let template = null, picked = 0, latest = 0, timer = null, running = false, ready = false;

  async function api(url, body) {
    const r = await fetch(url, { cache: 'no-store', ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  const setReady = ok => { ready = ok; $('tpRun').disabled = !ok || running; };

  function control(key, rule) {
    if (rule.type === 'value' && CHOICES[key]) {
      const set = el('fieldset', undefined, 'btn-row');
      set.append(el('legend', rule.label || key));
      CHOICES[key].forEach(v => {
        const l = el('label', undefined, 'check'), i = el('input');
        i.type = 'checkbox'; i.value = v; i.dataset.key = key;
        l.append(i, ' ' + v);
        set.append(l);
      });
      set.append(el('span', 'none ticked = all', 'an-muted'));
      return set;
    }
    if (rule.type === 'integer' || rule.type === 'number') {
      const l = el('label', rule.label || key), i = el('input');
      i.type = 'number'; i.dataset.key = key; i.step = rule.type === 'integer' ? '1' : 'any';
      if (rule.min !== undefined) i.min = rule.min;
      if (rule.max !== undefined) i.max = rule.max;
      l.append(i);
      return l;
    }
    return el('p', (rule.label || key) + ': this kind of value cannot be set here yet.', 'an-muted');
  }

  function parameters() {
    const out = {};
    Object.entries(template.params).forEach(([key, rule]) => {
      const inputs = [...$('tpControls').querySelectorAll('[data-key="' + key + '"]')];
      if (rule.type === 'value') { const v = inputs.filter(i => i.checked).map(i => i.value); if (v.length) out[key] = v; }
      else if (inputs[0] && inputs[0].value !== '') out[key] = Number(inputs[0].value);
    });
    return out;
  }

  const spec = () => ({ spec_version: '1.0', template_id: template.id, template_version: template.version,
    parameters: parameters(), scope: { batch_id: $('cqBatch').value || null } });

  function clearPreview() { $('tpEnglish').textContent = ''; $('tpSql').textContent = ''; $('tpValues').textContent = ''; $('tpPreview').hidden = true; }

  async function preview() {
    clearTimeout(timer);
    if (!template) return;
    const mine = ++latest;
    setReady(false);
    // a number box holding text reads as empty: it must not be dropped silently
    if ([...$('tpControls').querySelectorAll('input[type=number]')].some(i => i.validity.badInput)) { clearPreview(); return say('error', 'Age must be a number.'); }
    try {
      const d = await api('/api/templates/preview', { spec: spec() });
      if (mine !== latest) return;
      if (d.errors.length) { clearPreview(); return say('error', d.errors.map(e => e.message + ' (' + e.path.replace('parameters.', '') + ')').join(' ')); }
      $('tpEnglish').textContent = d.english;
      $('tpSql').textContent = d.sql;
      $('tpValues').textContent = d.values.length ? 'Values: ' + d.values.map((v, i) => '$' + (i + 1) + ' = ' + JSON.stringify(v)).join(' · ') : 'No values to fill in.';
      $('tpPreview').hidden = false;
      say(d.warnings.length ? 'info' : '', d.warnings.join(' '));
      setReady(true);
    } catch (e) { if (mine === latest) { clearPreview(); say('error', e.message); } }
  }
  const later = () => { latest++; setReady(false); clearTimeout(timer); timer = setTimeout(preview, 300); };

  async function pick(id) {
    const mine = ++picked;
    latest++; template = null; setReady(false); clearPreview(); $('tpControls').replaceChildren(); $('tpAbout').textContent = ''; say('', '');
    if (!id) return;
    try {
      const d = await api('/api/templates/' + encodeURIComponent(id));
      if (mine !== picked) return;
      template = d.template;
      $('tpAbout').textContent = template.description + ' Counted in ' + template.unit + '.';
      $('tpControls').replaceChildren(...Object.entries(template.params).map(([k, rule]) => control(k, rule)));
      preview();
    } catch (e) { if (mine === picked) say('error', e.message); }
  }

  async function run() {
    if (!ready || running) return;
    running = true; setReady(ready);
    say('info', 'Running…');
    try {
      const population = $('cqBatch').value;
      const result = await api('/api/templates/run', { spec: spec(), drilldown: $('tpDrill').checked });
      CioOutput.addRun(result, { scopeKey: population, tag: 'template' });
      say('success', [result.rows.length + (result.rows.length === 1 ? ' row' : ' rows') + ' added to Output below.', ...result.warnings].join(' '));
    } catch (e) { say('error', 'Error: ' + e.message); }
    running = false; setReady(ready);
  }

  async function load() {
    try {
      const d = await api('/api/templates');
      const groups = new Map();
      d.templates.forEach(t => {
        if (!groups.has(t.category)) { const g = el('optgroup'); g.label = t.category; groups.set(t.category, g); }
        groups.get(t.category).append(new Option(t.title, t.id));
      });
      $('tpPick').replaceChildren(new Option('Select a template…', ''), ...groups.values());
      pick($('tpPick').value);
    } catch (e) { say('error', 'Templates unavailable: ' + e.message); }
  }

  $('tpPick').addEventListener('change', e => pick(e.target.value));
  $('tpControls').addEventListener('input', later);
  $('tpRun').addEventListener('click', run);
  // the population, or the active cohort, changed: the question names it
  document.addEventListener('population-changed', preview);
  $('cqBatch').addEventListener('change', preview);
  setReady(false);
  load();
})();
