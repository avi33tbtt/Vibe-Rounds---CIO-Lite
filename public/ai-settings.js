'use strict';
// AI settings on the Analytics tab. Taken from VibeRounds-Clinical-Analytics-App (index.html).
// The key is only ever sent to the server, and the input is cleared after saving.
(function () {
  const $ = id => document.getElementById(id);
  const provider = $('llmProvider'), key = $('llmKey'), model = $('llmModel'), status = $('llmStatus');
  const say = (kind, text) => { status.className = 'status-output ' + kind; status.textContent = text; };
  let providers = {};

  async function api(url, body) {
    const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.status === 401) { location.href = '/login'; throw new Error('Signed out.'); }
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.success) throw new Error((d && d.error) || 'HTTP ' + r.status);
    return d;
  }

  const hint = () => { model.placeholder = (providers[provider.value] || {}).hint || 'model name'; };
  function show(d) {
    providers = d.providers;
    provider.value = d.provider;
    model.value = d.model;
    hint();
    const keyText = d.hasKey ? 'key set' + (d.keyLast4 ? ' ending ' + d.keyLast4 : '') : 'no key';
    $('llmSummary').textContent = '(' + providers[d.provider].label + '; ' + keyText + '; model: ' + (d.model || 'none') + ')';
  }

  async function act(button, work) {
    button.disabled = true;
    try { await work(); } catch (e) { say('error', 'Error: ' + e.message); }
    button.disabled = false;
  }

  provider.addEventListener('change', () => { model.value = ''; hint(); });
  $('llmSave').addEventListener('click', e => act(e.target, async () => {
    show(await api('/api/llm/settings', { provider: provider.value, apiKey: key.value.trim(), model: model.value.trim() }));
    key.value = '';
    say('success', 'Saved.');
  }));
  $('llmTest').addEventListener('click', e => act(e.target, async () => {
    say('info', 'Testing the saved settings (up to 15 seconds)…');
    const d = await api('/api/llm/test', {});
    if (d.ok) say('success', 'Connected: ' + d.model + ' answered in ' + d.ms + ' ms.');
    else say('error', 'Failed: ' + d.error);
  }));
  api('/api/llm/settings').then(show).catch(e => say('error', 'AI settings unavailable: ' + e.message));
})();
