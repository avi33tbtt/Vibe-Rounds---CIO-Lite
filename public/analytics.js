'use strict';
// Analytics tab: generate synthetic data, then download it or import it as a batch.
// Taken from VibeRounds-Clinical-Analytics-App (index.html).
(function () {
  const $ = id => document.getElementById(id);
  const status = $('synStatus'), buttons = [$('synImportBtn'), $('synDownloadBtn')];
  const CHUNK = 5000;   // entries per import request, as on the Import data tab
  const SLICE = 100;    // patients generated per request, so a small server never holds the whole set in memory
  const WAITS = [5, 10, 20, 30, 45];   // seconds between tries while the server restarts (generating and importing are safe to repeat)
  const say = (kind, text) => { status.className = 'status-output ' + kind; status.textContent = text; };

  async function post(url, body) {
    for (let i = 0; ; i++) {
      let r = null, failed = null;
      try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
      catch (e) { failed = e; }
      if (failed || [502, 503, 504].includes(r.status)) {
        if (i >= WAITS.length) throw failed || new Error('HTTP ' + r.status);
        say('info', 'The server did not answer; trying again in ' + WAITS[i] + ' seconds…');
        await new Promise(done => setTimeout(done, WAITS[i] * 1000));
        continue;
      }
      if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.success) throw new Error((d && (d.details || d.error)) || 'HTTP ' + r.status);
      return d;
    }
  }

  // parts: the bundle's JSON text in pieces, so the browser does not build one huge string
  function download(name, parts) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(parts, { type: 'application/json' }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function run(downloadOnly) {
    // Checked here, so a bad name is reported before the data is generated (same rule as the server)
    const batch = $('synBatch').value.trim() || 'synthetic_' + ($('synSeed').value || '42');
    const suffix = batch.replace(/[^a-zA-Z0-9]/g, '_').replace(/^_+|_+$/g, '');
    if (!downloadOnly && (!suffix || suffix.length > 30)) return say('error', 'The batch name needs 1 to 30 letters or digits.');
    buttons.forEach(b => { b.disabled = true; });
    let sent = 0;
    try {
      const settings = {
        count: $('synCount').value, years: $('synYears').value, seed: $('synSeed').value || 42,
        messy: $('synMessy').checked, inpatient: $('synInpatient').checked, enrich: $('synEnrich').checked,
        uncoded: $('synUncoded').value, insurance: $('synInsurance').checked, patterns: $('synPatterns').checked,
        payerMix: $('synPayerMix').value, uninsuredPct: $('synUninsured').value
      };
      const KINDS = ['patients', 'conditions', 'observations', 'medications', 'encounters', 'procedures', 'immunizations', 'allergies'];
      const total = Object.fromEntries(KINDS.map(k => [k, 0])), parts = [];
      let claims = null, skipped = 0, table = '', seed = settings.seed, count = 1;
      for (let from = 1; from <= count; from += SLICE) {
        say('info', from === 1 ? 'Generating synthetic data…' : 'Generating patients ' + from + ' onwards of ' + count + '…');
        const g = await post('/api/synthetic/generate', { ...settings, from, size: SLICE });
        const s = g.summary, entries = g.bundle.entry;
        count = s.slice.count;                 // the server's own limit on the number of patients
        seed = s.seed;
        settings.endDate = s.endDate;          // every slice uses the same end date, also across midnight
        for (const k of KINDS) total[k] += s[k];
        if (s.insurance) claims = (claims || 0) + s.insurance.claims;
        if (downloadOnly) {
          if (!parts.length) parts.push(JSON.stringify({ ...g.bundle, entry: [] }).replace(/\]\}$/, ''));
          parts.push((from === 1 ? '' : ',') + entries.map(e => JSON.stringify(e)).join(','));
          continue;
        }
        for (let off = 0; off < entries.length; off += CHUNK) {
          say('info', 'Importing patients ' + from + '–' + s.slice.to + ' of ' + count + ' (' + sent.toLocaleString() + ' resources so far)…');
          const d = await post('/api/import-fhir', { batchId: batch, bundle: { resourceType: 'Bundle', type: 'collection', entry: entries.slice(off, off + CHUNK) } });
          sent += Math.min(CHUNK, entries.length - off);
          skipped += d.imported.skipped || 0;
          table = d.batchSuffix;
        }
      }
      const made = KINDS.map(k => total[k].toLocaleString() + ' ' + k).join(', ') + (claims === null ? '' : ', ' + claims.toLocaleString() + ' claims');
      if (downloadOnly) {
        download('synthetic_fhir_seed' + seed + '.json', [...parts, ']}']);
        return say('success', 'Downloaded ' + made + '. The file can also be loaded on the Import data tab.');
      }
      say('success', 'Imported batch "' + batch + '" (tables end in _' + table.toLowerCase() + '): ' + made + (skipped ? '. ' + skipped + ' resources skipped.' : '.'));
      if (window.checkDatabase) window.checkDatabase();
      if (window.CioPopulation) window.CioPopulation.refresh();
    } catch (e) {
      say('error', 'Error: ' + e.message + (sent ? ' ' + sent.toLocaleString() + ' resources were already imported; run it again with the same settings to finish.' : ''));
    } finally {
      buttons.forEach(b => { b.disabled = false; });
    }
  }

  // Fills in settings that give the charts something to show; nothing is generated until one of the two buttons is used
  $('synDemoBtn').addEventListener('click', () => {
    for (const id of ['synPatterns', 'synEnrich', 'synInpatient', 'synInsurance']) $(id).checked = true;
    $('synCount').value = 500;
    $('synBatch').value = 'chart_demo';
    say('info', 'Chart demo settings filled in: 500 patients, batch chart_demo. Now generate and import. Tick Messy data as well for the data quality charts. The patterns are invented, not findings.');
  });
  $('synImportBtn').addEventListener('click', () => run(false));
  $('synDownloadBtn').addEventListener('click', () => run(true));
  // The batch name follows the seed until the user types a name of their own
  $('synSeed').addEventListener('input', () => {
    if (/^synthetic_-?\d*$/.test($('synBatch').value)) $('synBatch').value = 'synthetic_' + $('synSeed').value;
  });
})();
