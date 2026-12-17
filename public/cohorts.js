'use strict';
// Cohorts on the Analytics tab: create or edit one, activate or deactivate, delete. The active one limits every query (server side).
// Data text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
  const say = (id, kind, text) => { $(id).className = 'status-output ' + kind; $(id).textContent = text; };
  let editing = null, canChange = false, latest = 0, activeId;

  async function api(method, url, body) {
    const r = await fetch(url, { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  function button(text, click) {
    const b = el('button', text, 'btn-small');
    b.type = 'button';
    b.addEventListener('click', async () => {
      b.disabled = true;
      say('coListStatus', '', '');
      try { await click(); } catch (e) { say('coListStatus', 'error', e.message); }
      b.disabled = false;
    });
    return b;
  }

  function reset() {
    editing = null;
    $('coForm').reset();
    $('coFormTitle').textContent = 'Create a cohort';
    $('coSave').textContent = 'Create cohort';
    $('coCancel').hidden = true;
  }

  function edit(c) {
    editing = c.id;
    $('coPopulation').value = c.population; $('coName').value = c.name; $('coDescription').value = c.description; $('coSql').value = c.criteria;
    $('coFormTitle').textContent = 'Edit cohort: ' + c.name;
    $('coSave').textContent = 'Save changes';
    $('coCancel').hidden = false;
    $('cohortCreate').open = true;
    $('coName').focus();
  }

  async function change(method, c, action) {
    await api(method, '/api/cohorts/' + c.id + (action ? '/' + action : ''));
    if (editing === c.id && method === 'DELETE') reset();
    await load();
  }

  function draw(d) {
    const keep = $('coPopulation').value;
    $('coPopulation').replaceChildren(new Option('Select…', ''), ...d.populations.map(p => new Option(p.label, p.key)));
    $('coPopulation').value = keep;
    $('coCount').textContent = '(' + d.cohorts.length + ')';
    const active = d.cohorts.find(c => c.isActive);
    say('cohortBar', active ? 'success' : '', active ? 'Active cohort: ' + active.name + ' (' + (active.patients === null ? 'cannot be counted' : active.patients.toLocaleString() + ' patients') + '). Every query runs on it.' : '');

    const t = el('table'), head = el('tr'), wrap = el('div', undefined, 'table-wrap');
    ['Name', 'Population', 'Patients', 'SQL query', 'Status', ''].forEach(h => head.append(el('th', h)));
    t.append(head);
    d.cohorts.forEach(c => {
      const tr = el('tr'), name = el('td'), tools = el('td'), row = el('div', undefined, 'run-tools');
      name.append(el('strong', c.name));
      if (c.description) name.append(el('div', c.description, 'an-muted'));
      if (canChange) {
        if (!c.isActive) row.append(button('Activate', () => change('POST', c, 'activate')));
        else if (!c.isFull) row.append(button('Deactivate', () => change('POST', c, 'deactivate')));
        if (!c.isFull) row.append(button('Edit', async () => edit(c)), button('Delete', async () => {
          if (window.confirm('Delete the cohort "' + c.name + '"?')) await change('DELETE', c);
        }));
        else row.append(el('span', 'Full cohort: cannot be edited or deleted', 'an-muted'));
      }
      tools.append(row);
      const patients = el('td', c.patients === null ? 'error' : c.patients.toLocaleString());
      if (c.error) patients.title = c.error;
      tr.append(name, el('td', d.populations.find(p => p.key === c.population)?.label || c.population), patients,
        el('td', c.criteria || '(all patients)'), el('td', c.isActive ? 'Active' : ''), tools);
      t.append(tr);
    });
    wrap.append(t);
    $('coTable').replaceChildren(d.cohorts.length ? wrap : el('p', 'No cohorts yet: import a batch or generate synthetic data.', 'an-muted'));

    // When the active cohort changes, the picker moves to its population and the sections that show patients reload
    const now = active ? [active.id, active.patients, active.population, active.criteria].join(':') : '';
    if (now !== activeId) {
      const first = activeId === undefined;
      activeId = now;
      const sel = $('cqBatch');
      if (active && [...sel.options].some(o => o.value === active.option)) sel.value = active.option;
      if (!first || active) {
        sel.dispatchEvent(new Event('change'));
        document.dispatchEvent(new CustomEvent('population-changed'));
      }
    }
  }

  async function load() {
    const mine = ++latest;
    try {
      const d = await api('GET', '/api/cohorts');
      if (mine === latest) draw(d);
    } catch (e) { if (mine === latest) say('coListStatus', 'error', 'Cohorts unavailable: ' + e.message); }
  }

  $('coForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const body = { population: $('coPopulation').value, name: $('coName').value, description: $('coDescription').value, criteria: $('coSql').value };
    $('coSave').disabled = true;
    say('coStatus', 'info', 'Checking the query…');
    try {
      const d = editing ? await api('PUT', '/api/cohorts/' + editing, body) : await api('POST', '/api/cohorts', body);
      say('coStatus', 'success', (editing ? 'Saved' : 'Created and activated') + ': ' + d.patients.toLocaleString() + ' patients.');
      reset();
      await load();
    } catch (e) { say('coStatus', 'error', e.message); }
    $('coSave').disabled = false;
  });
  $('coCancel').addEventListener('click', () => { reset(); say('coStatus', '', ''); });
  $('coRefresh').addEventListener('click', load);
  // The list follows the populations: after imports, deletes and each visit to the tab (population.js)
  document.addEventListener('populations-loaded', load);

  api('GET', '/api/auth/me').then(d => {
    const p = d.user.permissions || [];
    canChange = p.includes('*') || p.includes('settings:write');
    $('cohortCreate').hidden = !canChange;
  }).catch(() => {}).then(load);
})();
