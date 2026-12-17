'use strict';
// AI settings: provider, model and API key, and the one place that talks to a provider.
// Taken from VibeRounds-Clinical-Analytics-App (evidence.js). Settings saved from the page are kept in the database
// (table app_settings), encrypted with AES-256-GCM, so they survive page reloads, restarts and redeploys.
// The encryption secret is SETTINGS_SECRET, or ADMIN_PASSWORD when that is not set. With neither, settings stay in
// server memory only. .env is the fallback for the key and model.
// getConfig() returns the real key: server code only, never send it to the browser or log it.

const crypto = require('crypto');

const PROVIDERS = {
  openrouter: { label: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', kind: 'openai', hint: 'provider/model-name' },
  openai: { label: 'ChatGPT (OpenAI)', url: 'https://api.openai.com/v1/chat/completions', kind: 'openai', hint: 'gpt-4o-mini' },
  anthropic: { label: 'Claude (Anthropic)', url: 'https://api.anthropic.com/v1/messages', kind: 'anthropic', hint: 'claude-sonnet-4-5' },
  nvidia: { label: 'NVIDIA (Nemotron)', url: 'https://integrate.api.nvidia.com/v1/chat/completions', kind: 'openai', hint: 'nvidia/llama-3.3-nemotron-super-49b-v1.5' },
  gemini: { label: 'Gemini (Google)', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', kind: 'openai', hint: 'gemini-2.5-flash' }
};
const cleanProvider = v => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(PROVIDERS, v.trim()) ? v.trim() : '');
const labelOf = cfg => PROVIDERS[cleanProvider(cfg && cfg.provider) || 'openrouter'].label;
const MODEL_RE = /^[A-Za-z0-9._:/-]{3,100}$/;   // openrouter.ai/models slug, e.g. provider/model-name or provider/model:free

const cleanKey = v => (typeof v === 'string' && /^[\x21-\x7e]{8,500}$/.test(v.trim()) ? v.trim() : '');
const cleanModel = v => (typeof v === 'string' && MODEL_RE.test(v.trim()) ? v.trim() : '');
const bad = msg => Object.assign(new Error(msg), { status: 400 });

let saved = {};   // { provider, apiKey, model } set from the page (and loaded from the database at start-up)

// ---- Keeping the settings in the database ----
const SETTINGS_ROW = 'ai_settings';
let store = { pool: null, state: 'memory' };   // state: 'memory' (no secret), 'database' (kept), 'error' (could not read or write)
const secretOf = env => env.SETTINGS_SECRET || env.ADMIN_PASSWORD || '';
const keyFor = secret => crypto.scryptSync(secret, 'cio-lite-ai-settings', 32);
function encrypt(obj, secret) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyFor(secret), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return 'v1:' + [iv, c.getAuthTag(), data].map(b => b.toString('base64')).join(':');
}
function decrypt(text, secret) {
  const [v, iv, tag, data] = String(text).split(':');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('unknown format');
  const d = crypto.createDecipheriv('aes-256-gcm', keyFor(secret), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8'));
}
// Creates the table and loads what was saved. Never throws: the app starts either way.
async function load(pool, env = process.env) {
  store = { pool: null, state: 'memory' };
  const secret = secretOf(env);
  if (!pool || !secret) return store.state;
  store.pool = pool;
  try {
    await pool.query('CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())');
    const r = await pool.query('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_ROW]);
    store.state = 'database';
    if (r.rows[0]) {
      try {
        const x = decrypt(r.rows[0].value, secret);
        saved = { provider: cleanProvider(x.provider), apiKey: cleanKey(x.apiKey), model: cleanModel(x.model) };
        if (!saved.provider) saved = {};
      } catch { console.error('Saved AI settings could not be read (the secret changed?): enter them again on the Analytics tab.'); }
    }
  } catch (e) { store.state = 'error'; console.error('AI settings could not be loaded from the database:', e.message || e.code); }
  return store.state;
}
async function persist(env = process.env) {
  if (!store.pool) return;
  try {
    await store.pool.query('INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()',
      [SETTINGS_ROW, encrypt(saved, secretOf(env))]);
    store.state = 'database';
  } catch (e) { store.state = 'error'; console.error('AI settings could not be saved to the database:', e.message || e.code); }
}

// The .env key and model belong to the .env provider only, so a key is never sent to another provider's host.
function getConfig(env = process.env) {
  const envProvider = cleanProvider(env.LLM_PROVIDER) || 'openrouter';
  const provider = saved.provider || envProvider;
  const same = provider === envProvider;
  const envKey = same ? cleanKey(env.OPENROUTER_API_KEY) : '', envModel = same ? cleanModel(env.OPENROUTER_MODEL) : '';
  return {
    provider,
    apiKey: saved.apiKey || envKey,
    keySource: saved.apiKey ? 'saved' : envKey ? 'env' : 'none',
    model: saved.model || envModel
  };
}

// What the browser may see. The last 4 characters are shown only for keys of 12+ characters.
function publicView(cfg) {
  return { provider: cfg.provider, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, hint: v.hint }])), hasKey: !!cfg.apiKey, keyLast4: cfg.apiKey.length >= 12 ? cfg.apiKey.slice(-4) : '', keySource: cfg.keySource, model: cfg.model, storage: store.state };
}

// Body { provider?, apiKey?, model? }. An empty value keeps the current one, except after a change of provider.
function save(body) {
  const b = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const text = k => { if (b[k] === undefined || b[k] === null) return ''; if (typeof b[k] !== 'string') throw bad(k + ' must be text'); return b[k].trim(); };
  const provider = text('provider'), apiKey = text('apiKey'), model = text('model');
  if (provider && !cleanProvider(provider)) throw bad('provider must be one of: ' + Object.keys(PROVIDERS).join(', '));
  if (apiKey && !cleanKey(apiKey)) throw bad('apiKey must be 8-500 printable characters with no spaces');
  if (model && !cleanModel(model)) throw bad('model must be 3-100 characters: letters, digits and . _ : / -');
  if (!provider && !apiKey && !model) throw bad('Send a provider, a model, an API key, or any of them');
  if (provider && provider !== getConfig().provider) {
    if (!apiKey || !model) throw bad("You changed the provider: enter that provider's API key and model too");
    saved = { provider, apiKey, model };
    return;
  }
  if (provider) saved.provider = provider;
  if (apiKey) saved.apiKey = apiKey;
  if (model) saved.model = model;
}

const TEST_TIMEOUT_MS = 15000;
const HTTP_MSG = {
  401: 'Unauthorized: the provider rejected the API key',
  403: 'Forbidden: the API key is not allowed to use this model',
  402: 'Payment required: the provider account has no credits for this model',
  404: 'Model not found: check the model name for this provider',
  408: 'The provider timed out',
  429: 'Rate limited by the provider (free models are limited more strictly): try again in a minute'
};
const httpMsg = (cfg, status) => HTTP_MSG[status] ? HTTP_MSG[status].replace('the provider', labelOf(cfg)).replace('The provider', labelOf(cfg)) : `${labelOf(cfg)} returned HTTP ${status}`;

// Sends messages to the configured provider and returns the model's text. Throws { status } errors (never the key).
// opts: { fetchImpl, timeoutMs, maxTokens, temperature, json }
async function request(cfg, messages, { fetchImpl = globalThis.fetch, timeoutMs = TEST_TIMEOUT_MS, maxTokens = 400, temperature, json = false, allowEmpty = false } = {}) {
  const P = PROVIDERS[cleanProvider(cfg.provider) || 'openrouter'], label = P.label, err = (m, st) => Object.assign(new Error(m), { status: st || 502 });
  if (typeof fetchImpl !== 'function') throw err('This Node version has no built-in fetch: use Node 18 or newer', 500);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
  let headers = { 'Content-Type': 'application/json' }, body;
  if (P.kind === 'anthropic') {
    headers['x-api-key'] = cfg.apiKey; headers['anthropic-version'] = '2023-06-01';
    const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n') + (json ? '\n\nReply with one JSON object only: no prose and no code fence.' : ''), turns = [];
    for (const m of messages.filter(m => m.role !== 'system')) { const last = turns[turns.length - 1]; if (last && last.role === m.role) last.content += '\n\n' + m.content; else turns.push({ role: m.role, content: m.content }); }
    if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', content: 'Follow the instructions above.' });
    body = { model: cfg.model, max_tokens: maxTokens, ...(system.trim() ? { system: system.trim() } : {}), messages: turns, ...(temperature !== undefined ? { temperature } : {}) };
  } else {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
    if (cleanProvider(cfg.provider) === 'openrouter' || !cleanProvider(cfg.provider)) headers['X-Title'] = 'Vibe Rounds - CIO Lite';
    const newOpenAi = cleanProvider(cfg.provider) === 'openai';   // current ChatGPT models need max_completion_tokens and accept only the default temperature
    body = { model: cfg.model, messages, [newOpenAi ? 'max_completion_tokens' : 'max_tokens']: maxTokens, ...(temperature !== undefined && !newOpenAi ? { temperature } : {}), ...(json && cleanProvider(cfg.provider) !== 'nvidia' ? { response_format: { type: 'json_object' } } : {}) };   // not every NVIDIA-hosted model accepts a JSON mode: the prompts ask for JSON anyway
  }
  try {
    const r = await fetchImpl(P.url, { method: 'POST', signal: ctl.signal, headers, body: JSON.stringify(body) });
    if (!r.ok) throw err(httpMsg(cfg, r.status));
    let j = null; try { j = await r.json(); } catch { /* below */ }
    if (!j || typeof j !== 'object') throw err(`${label} sent a reply that is not JSON`);
    if (j.error) throw err(`${label} reported an error for this model: check the model name and your account`);
    let text;
    if (P.kind === 'anthropic') { const parts = Array.isArray(j.content) ? j.content.filter(c => c && c.type === 'text' && typeof c.text === 'string') : []; text = parts.length ? parts.map(c => c.text).join('') : undefined; }
    else { const m = Array.isArray(j.choices) ? j.choices[0]?.message?.content : undefined; text = Array.isArray(m) ? m.filter(c => c && typeof c.text === 'string').map(c => c.text).join('') : m; }
    if (typeof text !== 'string' && allowEmpty && (P.kind === 'anthropic' ? Array.isArray(j.content) : Array.isArray(j.choices) && j.choices.length)) return '';   // the connection test only needs proof that the provider answered
    if (typeof text !== 'string') throw err(`${label} reply had no completion: check the model name and your account`);
    return text;
  } catch (e) {
    if (e.status) throw e;
    throw err(e && e.name === 'AbortError' ? `No answer from ${label} within ${Math.round(timeoutMs / 1000)} seconds` : `Could not reach ${label} (network error)`);
  } finally { clearTimeout(timer); }
}

// Returns { ok, ms, model, error? }. Never throws, never includes the key, never returns the model's text.
async function testConnection(cfg, { fetchImpl = globalThis.fetch, timeoutMs = TEST_TIMEOUT_MS } = {}) {   // undefined options fall back to the defaults
  const t0 = Date.now(), done = (ok, error) => ({ ok, ms: Date.now() - t0, model: cfg.model, ...(ok ? {} : { error }) });
  try { await request(cfg, [{ role: 'user', content: 'Reply OK' }], { fetchImpl, timeoutMs, maxTokens: 5, allowEmpty: true }); return done(true); }
  catch (e) { return done(false, e.status ? e.message : `Could not reach ${labelOf(cfg)} (network error)`); }
}

function register(app, opts = {}) {
  const fail = (res, err, what) => res.status(err.status || 500).json({ success: false, error: err.status ? err.message : what + ' failed' });
  app.get('/api/llm/settings', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, ...publicView(getConfig()) });
  });
  app.post('/api/llm/settings', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { save(req.body); await persist(); res.json({ success: true, ...publicView(getConfig()) }); }
    catch (err) { fail(res, err, 'Saving AI settings'); }
  });
  // Tests the current key and model. A failed call to the provider is a normal 200 with ok: false.
  app.post('/api/llm/test', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const cfg = getConfig();
      if (!cfg.apiKey) throw bad('No API key: save one first');
      if (!cfg.model) throw bad('No model: save a model name first');
      res.json({ success: true, ...(await testConnection(cfg, { fetchImpl: opts.fetch })) });
    } catch (err) { fail(res, err, 'Connection test'); }
  });
}

module.exports = { register, getConfig, request, load, labelOf };
