'use strict';
// Analytics tab: generate synthetic data, then download it or import it as a batch.
// Taken from VibeRounds-Clinical-Analytics-App (index.html).
(function () {
  const $ = id => document.getElementById(id);
  const status = $('synStatus'), buttons = [$('synImportBtn'), $('synDownloadBtn')];
  const CHUNK = 5000;   // entries per import request, as on the Import data tab
  const say = (kind, text) => { status.className = 'status-output ' + kind; status.textContent = text; };

  async function post(url, body) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && (d.details || d.error)) || 'HTTP ' + r.status);
    return d;
  }

  function download(name, bundle) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(bundle)], { type: 'application/json' }));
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
      say('info', 'Generating synthetic data…');
      const g = await post('/api/synthetic/generate', {
        count: $('synCount').value, years: $('synYears').value, seed: $('synSeed').value || 42,
        messy: $('synMessy').checked, inpatient: $('synInpatient').checked, enrich: $('synEnrich').checked,
        uncoded: $('synUncoded').value, insurance: $('synInsurance').checked,
        payerMix: $('synPayerMix').value, uninsuredPct: $('synUninsured').value
      });
      const s = g.summary;
      const made = ['patients', 'conditions', 'observations', 'medications', 'encounters', 'procedures', 'immunizations', 'allergies']
        .map(k => s[k].toLocaleString() + ' ' + k).join(', ') + (s.insurance ? ', ' + s.insurance.claims.toLocaleString() + ' claims' : '');
      if (downloadOnly) {
        download('synthetic_fhir_seed' + s.seed + '.json', g.bundle);
        return say('success', 'Downloaded ' + made + '. The file can also be loaded on the Import data tab.');
      }
      const entries = g.bundle.entry;
      let skipped = 0, table = '';
      for (let off = 0; off < entries.length; off += CHUNK) {
        say('info', 'Importing ' + off.toLocaleString() + ' of ' + entries.length.toLocaleString() + ' resources…');
        const d = await post('/api/import-fhir', { batchId: batch, bundle: { resourceType: 'Bundle', type: 'collection', entry: entries.slice(off, off + CHUNK) } });
        sent = Math.min(off + CHUNK, entries.length);
        skipped += d.imported.skipped || 0;
        table = d.batchSuffix;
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

  $('synImportBtn').addEventListener('click', () => run(false));
  $('synDownloadBtn').addEventListener('click', () => run(true));
  // The batch name follows the seed until the user types a name of their own
  $('synSeed').addEventListener('input', () => {
    if (/^synthetic_-?\d*$/.test($('synBatch').value)) $('synBatch').value = 'synthetic_' + $('synSeed').value;
  });
})();
