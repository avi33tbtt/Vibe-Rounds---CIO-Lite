'use strict';
// Reference ranges (R01b): the normal ranges used to flag lab results as low, normal or high.
// Taken from VibeRounds-Clinical-Analytics-App (evidence.js overrides section, commit 433ff95). Lab limits only (no risky pair,
// chronic or first-line kinds), no audit log. The reviewer's name is the signed-in user, not a field in the body.
//
//   GET    /api/lab-ranges                  -> { useDemo, useConvert, convertTable, note, ranges: [reviewer ranges], seed: [demo defaults] }
//   POST   /api/lab-ranges/settings         { useDemo?: bool, useConvert?: bool }   (administrator)
//   POST   /api/overrides                   { kind: 'lab_limit', key: <LOINC code>, decision, abnormal_low?, abnormal_high?, unit, sex?, age_min?, age_max?, label?, note? }
//                                           add or replace one range for (code, unit, sex, age band)   (administrator)
//   DELETE /api/overrides/:id               remove one range ("reset to default")   (administrator)
//   GET    /api/lab-ranges/module.js        lab-ranges.js wrapped for the browser (sets window.LabRanges); signed-in only
//   GET    /api/lab-units?code=<LOINC>      -> { units: [units seen for that code in the imported data] }
//   GET    /api/lab-ranges/export.csv       your ranges as CSV (?demo=1 adds the demo defaults)
//   POST   /api/lab-ranges/import           { csv, save?: true }   without save: a preview (nothing written); with save: every row is checked with the same
//                                           rules as POST /api/overrides and all rows are written in ONE statement, only when every row is valid   (administrator)
// Ranges and settings live in concept_overrides and app_settings (main connection; both closed to the read-only role).
// Units are read through the verified read-only connection.
// Self-test (no database): node routes-ranges.js --selftest

const LR = require('./lab-ranges');
const { LABS } = require('./terminology');
const { verifyReadOnly } = require('./readonly');

const CONVERT_KEY = 'lab_ranges_convert';   // unit conversion for judging: off unless the value is exactly 'on'
const DEMO_KEY = 'lab_ranges_use_demo';     // demo defaults: on unless the value is 'off'
const DECISIONS = ['accepted', 'edited'];
const KEY_RE = /^[A-Za-z0-9._:-]{1,100}$/;
const SEED_NAME = {}; for (const r of LR.RANGE_SEED) SEED_NAME[r.code] = r.name;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const noCtl = s => !/[\u0000-\u001f\u007f]/.test(s);
const has = v => v !== undefined && v !== null && v !== '';
const optText = (v, name, max) => {
  if (!has(v)) return null;
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const t = v.trim();
  if (t.length > max || !noCtl(t)) throw bad(`${name} must be at most ${max} characters, with no control characters`);
  return t || null;
};
const optNum = (v, name) => {
  if (!has(v)) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e9) throw bad(`${name} must be a number`);
  return v;
};

// Validates a body and returns a clean row (400 with a plain message otherwise). Only fixed lists, patterns and numbers get through.
function clean(body, reviewer) {
  const b = body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('body must be an object');
  if (b.kind !== 'lab_limit') throw bad('kind must be lab_limit');
  if (!DECISIONS.includes(b.decision)) throw bad(`decision must be one of: ${DECISIONS.join(', ')}`);
  const key = typeof b.key === 'string' ? b.key.trim() : '';
  if (!KEY_RE.test(key)) throw bad('key must be 1-100 characters: letters, digits and . _ : -');
  if (has(b.key2)) throw bad('key2 is built from unit, sex and age: do not send it');
  const low = optNum(b.abnormal_low, 'abnormal_low'), high = optNum(b.abnormal_high, 'abnormal_high');
  if (low === null && high === null) throw bad('a range needs abnormal_low or abnormal_high');
  if (low !== null && high !== null && !(low < high)) throw bad('abnormal_low must be below abnormal_high');
  const unit = optText(b.unit, 'unit', 40);
  if (!unit) throw bad('unit is required');
  const v = LR.validateRange({ code: key, unit, low, high, sex: b.sex, ageMin: b.age_min, ageMax: b.age_max });
  if (v.errors.length) throw bad(v.errors.join('; '));
  const who = optText(reviewer, 'reviewer', 60);
  if (!who) throw bad('Sign in required.', 401);
  return { key, key2: LR.encodeKey2(v.value), decision: b.decision, label: optText(b.label, 'label', 200), abnormal_low: low, abnormal_high: high,
    note: optText(b.note, 'note', 500), reviewed_by: who };
}

const COLS = 'id, key, key2, decision, label, abnormal_low::float8 AS abnormal_low, abnormal_high::float8 AS abnormal_high, note, source, reviewed_by, reviewed_at';

function rangeRow(o) {
  const d = Object.values(LABS).find(x => x.code === o.key) || null, k2 = LR.decodeKey2(o.key2);
  return { id: o.id, key: o.key, code: o.key, name: (d && d.display) || SEED_NAME[o.key] || o.key, unit: k2.unit || (d && d.unit) || '', sex: k2.sex, ageMin: k2.ageMin, ageMax: k2.ageMax,
    low: o.abnormal_low, high: o.abnormal_high, note: o.note, reviewedBy: o.reviewed_by, reviewedAt: o.reviewed_at, source: 'reviewer' };
}

// the tab's ranges and switches, as the Analytics templates need them
async function load(pool) {
  const rows = (await pool.query(`SELECT ${COLS} FROM concept_overrides WHERE kind = 'lab_limit' AND decision <> 'rejected' ORDER BY reviewed_at DESC, id DESC LIMIT 5000`)).rows;
  const set = new Map((await pool.query('SELECT key, value FROM app_settings WHERE key = ANY($1)', [[DEMO_KEY, CONVERT_KEY]])).rows.map(r => [r.key, r.value]));
  return { reviewer: rows.map(rangeRow), useDemo: set.get(DEMO_KEY) !== 'off', useConvert: set.get(CONVERT_KEY) === 'on' };
}

function register(app, pool, getReadPool) {
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      res.json({ success: true, ...(await work(req)) });
    } catch (e) {
      const missing = e.code === '42P01';
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, ...(e.extra || {}), error: e.status ? e.message : missing ? 'The reference ranges table is missing: restart the app or run Initialize.' : what + ' failed' });
    }
  });
  const setting = async key => { try { const r = await pool.query('SELECT value FROM app_settings WHERE key = $1', [key]); return r.rows[0] ? r.rows[0].value : null; } catch (e) { return null; } };

  route('get', '/api/lab-ranges', 'Listing reference ranges', async () => {
    const r = await pool.query(`SELECT ${COLS} FROM concept_overrides WHERE kind = 'lab_limit' AND decision <> 'rejected' ORDER BY reviewed_at DESC, id DESC LIMIT 5000`);
    return { useDemo: (await setting(DEMO_KEY)) !== 'off', useConvert: (await setting(CONVERT_KEY)) === 'on', convertTable: LR.UNIT_CONVERT, note: LR.SEED_NOTE, ranges: r.rows.map(rangeRow),
      seed: LR.RANGE_SEED.map(x => ({ code: x.code, name: x.name, unit: x.unit, low: x.low, high: x.high, sex: x.sex, ageMin: x.ageMin, ageMax: x.ageMax, source: 'demo default' })) };
  });

  route('post', '/api/lab-ranges/settings', 'Saving the range switches', async req => {
    const b = req.body, isB = x => typeof x === 'boolean';
    if (!b || typeof b !== 'object' || Array.isArray(b) || (b.useDemo === undefined && b.useConvert === undefined) || (b.useDemo !== undefined && !isB(b.useDemo)) || (b.useConvert !== undefined && !isB(b.useConvert))) throw bad('Send useDemo and/or useConvert, each true or false');
    const up = 'INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()';
    if (b.useDemo !== undefined) await pool.query(up, [DEMO_KEY, b.useDemo ? 'on' : 'off']);
    if (b.useConvert !== undefined) await pool.query(up, [CONVERT_KEY, b.useConvert ? 'on' : 'off']);
    const out = {}; if (b.useDemo !== undefined) out.useDemo = b.useDemo; if (b.useConvert !== undefined) out.useConvert = b.useConvert;
    return out;
  });

  route('post', '/api/overrides', 'Saving the range', async req => {
    const o = clean(req.body, String(req.user.email || '').slice(0, 60));
    const r = await pool.query(
      `INSERT INTO concept_overrides (kind, key, key2, decision, label, abnormal_low, abnormal_high, note, source, reviewed_by)
       VALUES ('lab_limit', $1, $2, $3, $4, $5, $6, $7, 'manual', $8)
       ON CONFLICT (kind, key, key2) DO UPDATE SET decision = EXCLUDED.decision, label = EXCLUDED.label, abnormal_low = EXCLUDED.abnormal_low,
         abnormal_high = EXCLUDED.abnormal_high, note = EXCLUDED.note, source = EXCLUDED.source, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = NOW()
       RETURNING ${COLS}`, [o.key, o.key2, o.decision, o.label, o.abnormal_low, o.abnormal_high, o.note, o.reviewed_by]);
    return { override: r.rows[0], range: rangeRow(r.rows[0]) };
  });

  route('delete', '/api/overrides/:id', 'Deleting the range', async req => {
    if (!/^\d{1,9}$/.test(String(req.params.id))) throw bad('id must be a whole number');
    const r = await pool.query("DELETE FROM concept_overrides WHERE id = $1 AND kind = 'lab_limit' RETURNING id", [Number(req.params.id)]);
    if (!r.rowCount) throw bad('Range not found', 404);
    return { deleted: r.rows[0].id };
  });

  const variantKey = v => [v.code, String(v.unit || '').toLowerCase(), v.sex || '', has(v.ageMin) ? v.ageMin : -1, has(v.ageMax) ? v.ageMax : -1].join('|');
  const loadRanges = async () => (await pool.query(`SELECT ${COLS} FROM concept_overrides WHERE kind = 'lab_limit' AND decision <> 'rejected' ORDER BY reviewed_at DESC, id DESC LIMIT 5000`)).rows.map(rangeRow);

  // CSV download (a file, not JSON)
  app.get('/api/lab-ranges/export.csv', async (req, res) => {
    try {
      if (!req.user || req.user.id == null) throw bad('Sign in required.', 401);
      const list = (await loadRanges()).map(r => ({ code: r.code, unit: r.unit, low: r.low, high: r.high, sex: r.sex, ageMin: r.ageMin, ageMax: r.ageMax, note: r.note }));
      if (req.query && req.query.demo === '1') for (const d of LR.RANGE_SEED) list.push({ code: d.code, unit: d.unit, low: d.low, high: d.high, sex: d.sex, ageMin: d.ageMin, ageMax: d.ageMax, note: d.note });
      res.set('Content-Type', 'text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="reference-ranges.csv"').set('Cache-Control', 'no-store').send(LR.rangesToCsv(list));
    } catch (e) {
      console.error('Exporting reference ranges failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'Exporting reference ranges failed' });
    }
  });

  route('post', '/api/lab-ranges/import', 'Importing reference ranges', async req => {
    const b = req.body;
    if (!b || typeof b !== 'object' || Array.isArray(b) || typeof b.csv !== 'string') throw bad('Send { csv: "..." }');
    if (b.save !== undefined && typeof b.save !== 'boolean') throw bad('save must be true or false');
    const parsed = LR.parseRangesCsv(b.csv);
    if (parsed.errors.length) throw bad(parsed.errors[0]);
    const have = new Set((await loadRanges()).map(variantKey));
    const rows = parsed.rows.map(r => ({ line: r.line, ok: r.ok, errors: r.errors, value: r.value, note: r.note, action: r.ok ? (have.has(variantKey(r.value)) ? 'replace' : 'add') : 'skip', appliesTo: r.ok ? LR.describe(r.value) : null }));
    const summary = { rows: rows.length, valid: rows.filter(r => r.ok).length, invalid: rows.filter(r => !r.ok).length, add: rows.filter(r => r.action === 'add').length, replace: rows.filter(r => r.action === 'replace').length };
    if (b.save !== true) return { saved: false, summary, rows };
    if (summary.invalid) throw Object.assign(bad('Nothing was saved: fix the rows marked invalid first.'), { extra: { summary, rows } });
    if (!rows.length) throw bad('The file has no rows.');
    const who = String(req.user.email || '').slice(0, 60);
    // Every row goes through the same checks as a single range (clean); one bad row stops the whole save
    const cleaned = parsed.rows.map(r => clean({ kind: 'lab_limit', decision: 'edited', key: r.value.code, unit: r.value.unit, sex: r.value.sex, age_min: r.value.ageMin, age_max: r.value.ageMax,
      abnormal_low: r.value.low, abnormal_high: r.value.high, note: r.note }, who));
    const seen = new Set(); for (const o of cleaned) { const k = o.key + '\u0000' + o.key2; if (seen.has(k)) throw bad('The file has the same range twice (' + o.key + ', ' + o.key2 + '). Nothing was saved.'); seen.add(k); }
    const col = k => cleaned.map(o => o[k]);
    await pool.query(`INSERT INTO concept_overrides (kind, key, key2, decision, abnormal_low, abnormal_high, note, source, reviewed_by)
      SELECT 'lab_limit', t.key, t.key2, 'edited', t.lo, t.hi, t.note, 'manual', $6::text
      FROM unnest($1::text[], $2::text[], $3::numeric[], $4::numeric[], $5::text[]) AS t(key, key2, lo, hi, note)
      ON CONFLICT (kind, key, key2) DO UPDATE SET decision = EXCLUDED.decision, abnormal_low = EXCLUDED.abnormal_low, abnormal_high = EXCLUDED.abnormal_high,
        note = EXCLUDED.note, source = EXCLUDED.source, reviewed_by = EXCLUDED.reviewed_by, reviewed_at = NOW()`,
      [col('key'), col('key2'), col('abnormal_low'), col('abnormal_high'), col('note'), who]);
    return { saved: true, summary, rows };
  });

  // lab-ranges.js for the browser: the same file the server uses, wrapped so it sets window.LabRanges (no require, no module on the page)
  let moduleJs = null;
  app.get('/api/lab-ranges/module.js', (req, res) => {
    try {
      if (!moduleJs) moduleJs = '(function(){var module={exports:{}},require=function(){throw new Error("require is not available in the browser")};require.main=null;\n'
        + require('fs').readFileSync(require('path').join(__dirname, 'lab-ranges.js'), 'utf8') + '\nwindow.LabRanges=module.exports;})();';
      res.type('application/javascript').set('Cache-Control', 'no-cache').send(moduleJs);
    } catch (e) { res.status(500).type('text/plain').send('lab-ranges.js could not be read'); }
  });

  route('get', '/api/lab-units', 'Listing units', async req => {
    const code = req.query && req.query.code;
    if (typeof code !== 'string' || !KEY_RE.test(code)) throw bad('code must be 1-100 characters: letters, digits and . _ : -');
    const db = await verifyReadOnly(getReadPool());
    const t = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name LIKE 'fhir\\_observation%' ORDER BY table_name LIMIT 60");
    const names = t.rows.map(r => r.table_name).filter(n => /^fhir_observation(_[a-z0-9_]{1,60})?$/.test(n));
    if (!names.length) return { units: [] };
    const r = await db.query(`SELECT DISTINCT unit FROM (${names.map(n => `SELECT unit FROM "${n}" WHERE code = $1 AND unit IS NOT NULL AND unit <> ''`).join(' UNION ALL ')}) u ORDER BY unit LIMIT 50`, [code]);
    return { units: r.rows.map(x => x.unit) };
  });
}

module.exports = { register, load, clean, rangeRow, DEMO_KEY, CONVERT_KEY };

module.exports.selftest = async () => {
  const assert = require('assert');
  // clean(): good rows
  const ok = clean({ kind: 'lab_limit', key: '718-7', decision: 'edited', abnormal_low: 11, abnormal_high: 12.5, unit: 'g/dL', sex: 'F', age_min: 18, note: ' x ' }, 'a@b.c');
  assert.strictEqual(ok.key2, 'g/dL|F|18-'); assert.strictEqual(ok.note, 'x'); assert.strictEqual(ok.reviewed_by, 'a@b.c');
  assert.strictEqual(clean({ kind: 'lab_limit', key: '4548-4', decision: 'accepted', abnormal_high: 5.6, unit: '%' }, 'a').key2, '%');
  // clean(): refusals
  const refuse = (b, re) => assert.throws(() => clean(b, 'a'), e => e.status === 400 && re.test(e.message), JSON.stringify(b));
  const g = { kind: 'lab_limit', key: '718-7', decision: 'edited', abnormal_low: 1, abnormal_high: 2, unit: 'g/dL' };
  refuse({ ...g, kind: 'chronic' }, /kind/); refuse({ ...g, decision: 'rejected' }, /decision/); refuse({ ...g, key: "x'; DROP" }, /key/);
  refuse({ ...g, key2: 'z' }, /key2/); refuse({ ...g, abnormal_low: 3 }, /below/); refuse({ ...g, abnormal_low: '1' }, /number/);
  refuse({ ...g, abnormal_low: null, abnormal_high: null }, /needs/); refuse({ ...g, unit: '' }, /unit/); refuse({ ...g, sex: 'X' }, /sex/);
  refuse({ ...g, age_min: 50, age_max: 40 }, /age/); refuse({ ...g, note: 'a\u0001b' }, /control/); refuse([], /object/);
  assert.throws(() => clean(g, ''), e => e.status === 401);
  // routes with a stand-in database
  const handlers = {}, app = {}; for (const m of ['get', 'post', 'delete']) app[m] = (p, h) => { handlers[m + ' ' + p] = h; };
  const log = []; let rows = [];
  const pool = { query: async (sql, p) => { log.push({ sql, p }); if (/FROM app_settings/.test(sql)) return { rows: [] }; if (/^INSERT INTO concept_overrides/.test(sql)) return { rows: [{ id: 7, key: p[0], key2: p[1], decision: p[2], abnormal_low: p[4], abnormal_high: p[5], note: p[6], reviewed_by: p[7], reviewed_at: 'now' }] };
    if (/^DELETE/.test(sql)) return { rows: p[0] === 7 ? [{ id: 7 }] : [], rowCount: p[0] === 7 ? 1 : 0 }; if (/FROM concept_overrides/.test(sql)) return { rows }; return { rows: [], rowCount: 0 }; } };
  register(app, pool, () => null);
  const call = async (k, { user = { id: 1, email: 'a@b.c' }, body, query = {}, params = {} } = {}) => {
    let code = 200, out; const res = { set() { return res; }, status(c) { code = c; return res; }, json(o) { out = o; return res; } };
    const e = console.error; console.error = () => {}; try { await handlers[k]({ user, body, query, params }, res); } finally { console.error = e; }
    return { code, out };
  };
  assert.strictEqual((await call('get /api/lab-ranges', { user: null })).code, 401);
  let r = await call('get /api/lab-ranges'); assert.ok(r.out.useDemo && !r.out.useConvert && r.out.seed.length === LR.RANGE_SEED.length && r.out.ranges.length === 0);
  rows = [{ id: 7, key: '718-7', key2: 'g/dL|F|18-', abnormal_low: 11, abnormal_high: 12.5, reviewed_by: 'a', reviewed_at: 'x' }];
  r = await call('get /api/lab-ranges'); assert.deepStrictEqual([r.out.ranges[0].unit, r.out.ranges[0].sex, r.out.ranges[0].ageMin, r.out.ranges[0].name], ['g/dL', 'F', 18, 'Hemoglobin']);
  for (const b of [undefined, {}, { useDemo: 'yes' }, { useConvert: 1 }, []]) assert.strictEqual((await call('post /api/lab-ranges/settings', { body: b })).code, 400);
  log.length = 0; r = await call('post /api/lab-ranges/settings', { body: { useDemo: false, useConvert: true } });
  assert.deepStrictEqual([r.code, r.out.useDemo, r.out.useConvert], [200, false, true]); assert.deepStrictEqual(log.map(l => l.p), [[DEMO_KEY, 'off'], [CONVERT_KEY, 'on']]);
  r = await call('post /api/overrides', { body: { ...g, sex: 'F', age_min: 18, reviewed_by: 'someone else' } }); assert.strictEqual(r.code, 200); assert.strictEqual(r.out.range.reviewedBy, 'a@b.c'); assert.strictEqual(r.out.range.unit, 'g/dL');
  assert.strictEqual((await call('post /api/overrides', { body: { ...g, kind: 'risky_pair' } })).code, 400);
  assert.strictEqual((await call('post /api/overrides', { body: g, user: null })).code, 401);
  assert.strictEqual((await call('delete /api/overrides/:id', { params: { id: '7' } })).code, 200);
  assert.strictEqual((await call('delete /api/overrides/:id', { params: { id: '8' } })).code, 404);
  assert.strictEqual((await call('delete /api/overrides/:id', { params: { id: '1; DROP' } })).code, 400);
  for (const c of [undefined, "x'; DROP", 'a b', ['1', '2'], '']) assert.strictEqual((await call('get /api/lab-units', { query: { code: c } })).code, 400, 'bad code');
  assert.strictEqual((await call('get /api/lab-units', { query: { code: '718-7' } })).code, 503, 'no read-only connection');
  // CSV: preview writes nothing; save refuses the whole file when one row is bad; export is a CSV file
  rows = [];
  const csv = 'code,unit,low,high,sex,age_min,age_max,note\n718-7,g/dL,13,17,M,18,,x\n2339-0,mg/dL,65,95,,,,\n';
  log.length = 0; r = await call('post /api/lab-ranges/import', { body: { csv } });
  assert.deepStrictEqual([r.code, r.out.saved, r.out.summary.add, r.out.summary.invalid], [200, false, 2, 0]); assert.ok(!log.some(l => /^INSERT/.test(l.sql)), 'preview writes nothing');
  log.length = 0; r = await call('post /api/lab-ranges/import', { body: { csv: csv + '3094-0,mg/dL,20,7,,,,\n', save: true } });
  assert.strictEqual(r.code, 400); assert.strictEqual(r.out.summary.invalid, 1); assert.ok(r.out.rows && !log.some(l => /^INSERT/.test(l.sql)), 'one bad row saves nothing');
  log.length = 0; r = await call('post /api/lab-ranges/import', { body: { csv, save: true } });
  assert.deepStrictEqual([r.code, r.out.saved], [200, true]); const ins = log.filter(l => /^INSERT/.test(l.sql)); assert.strictEqual(ins.length, 1, 'one statement'); assert.deepStrictEqual(ins[0].p[0], ['718-7', '2339-0']); assert.strictEqual(ins[0].p[5], 'a@b.c');
  for (const b of [undefined, {}, { csv: 5 }, { csv, save: 'yes' }, { csv: '' }]) assert.strictEqual((await call('post /api/lab-ranges/import', { body: b })).code, 400);
  assert.strictEqual((await call('post /api/lab-ranges/import', { body: { csv }, user: null })).code, 401);
  { const h = {}; let sent; const res = { set(k, v) { if (typeof k === 'object') Object.assign(h, k); else h[k] = v; return res; }, status() { return res; }, json() { return res; }, send(x) { sent = x; return res; } };
    await handlers['get /api/lab-ranges/export.csv']({ user: { id: 1 }, query: { demo: '1' } }, res);
    assert.ok(/text\/csv/.test(h['Content-Type']) && /reference-ranges\.csv/.test(h['Content-Disposition'])); assert.ok(sent.split('\n').length > LR.RANGE_SEED.length, 'demo rows added'); }
  console.log('routes-ranges selftest ok');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest().catch(e => { console.error(e); process.exit(1); });
