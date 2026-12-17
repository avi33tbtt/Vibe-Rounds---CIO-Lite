'use strict';
// Analytics tab: "Connect to a FHIR server" (/api/ehr/*). Taken from VibeRounds-Clinical-Analytics-App (index.html, commit 433ff95).
// Logins and keys stay in the page's fields and go only with the request. Server text is only ever set with textContent.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
  const say = (kind, text) => { $('ehrStatus').className = 'status-output ' + kind; $('ehrStatus').textContent = text; };
  let presets = [], job = null, loaded = false;

  async function api(url, body) {
    const r = await fetch(url, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  // Only the fields of the chosen login and patient source are shown
  function show() {
    const fit = (sel, value) => document.querySelectorAll(sel).forEach(x => { x.hidden = !x.dataset.for.split(' ').includes(value); });
    fit('.ehr-auth', $('ehrAuth').value);
    fit('.ehr-src', $('ehrSrc').value);
  }
  function applyPreset() {
    const p = presets.find(x => x.id === $('ehrPreset').value);
    if (!p) return;
    $('ehrUrl').value = p.baseUrl || ''; $('ehrAuth').value = p.auth || 'none'; $('ehrSrc').value = p.source || 'list';
    $('ehrQP').value = p.queryProfile || 'default'; $('ehrAlg').value = p.alg || 'RS384'; $('ehrIds').value = p.ids || '';
    $('ehrNote').textContent = p.note || '';
    show();
  }

  function connection() {
    const headers = {};
    $('ehrHdrs').value.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => { const i = l.indexOf(':'); if (i > 0) headers[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    const type = $('ehrAuth').value, only = (types, id) => (types.includes(type) ? $(id).value : '');
    // a secret typed for another kind of login is not sent
    return { baseUrl: $('ehrUrl').value.trim(), auth: { type, headers: type === 'none' ? {} : headers,
      token: only(['bearer'], 'ehrToken'), username: only(['basic'], 'ehrUser'), password: only(['basic'], 'ehrPass'),
      clientId: only(['client_secret', 'private_key_jwt'], 'ehrCid'), clientSecret: only(['client_secret'], 'ehrSecret'), clientAuth: $('ehrClientAuth').value,
      tokenUrl: only(['client_secret', 'private_key_jwt'], 'ehrTokenUrl'), scope: only(['client_secret', 'private_key_jwt'], 'ehrScope'),
      alg: $('ehrAlg').value, kid: only(['private_key_jwt'], 'ehrKid'), privateKey: only(['private_key_jwt'], 'ehrKey') } };
  }

  async function load() {
    if (loaded) return;
    loaded = true;
    try {
      const d = await api('/api/ehr/info');
      presets = d.presets;
      $('ehrPreset').replaceChildren(...presets.map(p => new Option(p.name, p.id)));
      $('ehrMax').max = d.maxPatients;
      $('ehrRes').replaceChildren(el('span', 'Include:'), ...d.resources.map(name => {
        const label = el('label'), box = el('input');
        label.className = 'check'; box.type = 'checkbox'; box.value = name; box.checked = true;
        label.append(box, ' ' + name);
        return label;
      }));
      applyPreset();
    } catch (e) { loaded = false; say('error', 'Could not load the settings: ' + e.message); }
  }

  async function test() {
    const b = $('ehrTest');
    b.disabled = true; say('info', 'Testing…');
    try {
      const d = await api('/api/ehr/test', { connection: connection() });
      say('success', 'Connected to ' + d.host + '. FHIR ' + (d.fhirVersion || '?') + (d.software ? ', ' + d.software : '') + (d.authenticated ? ', login sent' : '') + '.'
        + (d.listPatients ? '' : ' This server does not list patients without search settings: use patient ids, a Group or Bulk export.'));
    } catch (e) { say('error', 'Error: ' + e.message); }
    finally { b.disabled = false; }
  }

  const running = on => { $('ehrFetch').disabled = on; $('ehrCancel').disabled = !on; };

  async function poll() {
    let j;
    try { j = (await api('/api/ehr/jobs/' + job)).job; }
    catch (e) { running(false); return say('error', 'Lost track of the fetch: ' + e.message + ' (a restarted server forgets running fetches; what was imported stays in the batch).'); }
    const got = Object.entries(j.resources).map(([k, n]) => k + ' ' + n).join(', ');
    const warn = j.errors.length ? ' Warnings (' + j.errors.length + '): ' + j.errors.slice(0, 3).join(' | ') : '';
    if (j.status === 'running') {
      say('info', (j.server || '') + ' · ' + j.phase + ': ' + j.patientsDone + '/' + j.patientsTotal + ' patients, ' + j.imported.toLocaleString() + ' resources imported (' + (got || 'none yet') + '), ' + j.seconds + ' s.' + warn);
      return void setTimeout(poll, 1500);
    }
    running(false);
    say(j.status === 'done' ? 'success' : 'error', (j.message || j.status) + warn + (j.status === 'done' ? ' Choose it under Population / batch, or make a cohort from it.' : ''));
    if (j.imported) {
      if (window.checkDatabase) window.checkDatabase();
      if (window.CioPopulation) window.CioPopulation.refresh();
    }
  }

  async function fetchData() {
    if (!$('dataAttest').checked) return say('error', 'Tick the confirmation on the Import data tab first: the data must be consented, de-identified and ethically approved.');
    running(true); say('info', 'Starting…');
    try {
      const d = await api('/api/ehr/fetch', { connection: connection(), batchId: $('ehrBatch').value.trim(), maxPatients: Number($('ehrMax').value) || 25,
        source: { type: $('ehrSrc').value, ids: $('ehrIds').value, groupId: $('ehrGroup').value.trim(), patientQuery: $('ehrPq').value },
        queryProfile: $('ehrQP').value, queryOverrides: $('ehrQ').value, resources: [...document.querySelectorAll('#ehrRes input:checked')].map(x => x.value) });
      job = d.jobId;
      poll();
    } catch (e) { running(false); say('error', 'Error: ' + e.message); }
  }

  $('ehrPanel').addEventListener('toggle', () => { if ($('ehrPanel').open) load(); });
  $('ehrPreset').addEventListener('change', applyPreset);
  $('ehrAuth').addEventListener('change', show);
  $('ehrSrc').addEventListener('change', show);
  $('ehrKeyFile').addEventListener('change', async e => { const f = e.target.files[0]; if (f && f.size < 100000) $('ehrKey').value = await f.text(); e.target.value = ''; });
  $('ehrTest').addEventListener('click', test);
  $('ehrFetch').addEventListener('click', fetchData);
  $('ehrCancel').addEventListener('click', () => api('/api/ehr/jobs/' + job + '/cancel', {}).catch(e => say('error', 'Could not cancel: ' + e.message)));
  show();
})();
