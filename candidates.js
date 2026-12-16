'use strict';
// Candidate codes for text strings (C01b): real codes for the model and the reviewer to choose from; nothing here invents one.
// Taken from VibeRounds-Clinical-Analytics-App (knowledge.js, enrichment candidates, commit 433ff95). Only strings come in, only reference data is read.
//   dx, pr            the bundled demo dictionary (terminology.js), plus snomed_dictionary / snomed_concept when those tables exist
//   rx, ob, al, im    the bundled demo dictionary only
// A string with no candidate is 'unverified': the proposal step must not pick a code for it.
// Self-test (no database):  node candidates.js --selftest

const T = require('./terminology');

const MAX_STRINGS = 100, MAX_LEN = 200, MAX_CANDIDATES = 8, MIN_SCORE = 0.3;
const STOP = new Set(['a', 'an', 'and', 'of', 'the', 'with', 'for', 'in', 'to', 'on', 'at', 'by']);
// words that say little about WHICH concept is meant: dropped from matching unless nothing else is left (so "high bp" is matched on "bp", not on "high")
const GENERIC = new Set(['high', 'low', 'disease', 'disorder', 'chronic', 'acute', 'syndrome', 'unspecified', 'other', 'left', 'right', 'history', 'screening']);
const SOURCES = {   // domain -> bundled dictionary, code system, and whether the SNOMED reference tables apply
  dx: { dict: T.CONDITIONS,     system: T.SYSTEMS.snomed, snomed: true },
  pr: { dict: T.PROCEDURES,     system: T.SYSTEMS.snomed, snomed: true },
  rx: { dict: T.MEDICATIONS,    system: T.SYSTEMS.rxnorm, snomed: false },
  ob: { dict: T.LABS,           system: T.SYSTEMS.loinc,  snomed: false },
  al: { dict: T.ALLERGENS,      system: T.SYSTEMS.snomed, snomed: false },
  im: { dict: T.IMMUNIZATIONS,  system: T.SYSTEMS.cvx,    snomed: false }
};
const httpErr = (status, message) => Object.assign(new Error(message), { status });
// same normalization as the coverage endpoint and the join in analytics.js (lower case, trimmed, white space collapsed, 500 characters at most)
const normKey = v => { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 500); return t || null; };
const tokens = s => {
  const all = String(s).toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(t => t && !STOP.has(t));
  const core = all.filter(t => !GENERIC.has(t)); return core.length ? core : all;
};
const tokMatch = (a, b) => a === b || (a.length >= 3 && b.length >= 3 && !/^\d/.test(a) && !/^\d/.test(b) && (a.startsWith(b) || b.startsWith(a)));
// 0..1 similarity of the string's tokens to one candidate text. Prefix matches stand in for abbreviations ("amox" ~ "amoxicillin"); numbers must be equal.
function similarity(sTok, text) {
  const cTok = tokens(text); if (!sTok.length || !cTok.length) return 0;
  if (sTok.join(' ') === cTok.join(' ')) return 1;
  const used = new Set(); let m = 0;
  for (const s of sTok) {
    let at = cTok.findIndex((c, i) => !used.has(i) && c === s); if (at < 0) at = cTok.findIndex((c, i) => !used.has(i) && tokMatch(s, c));
    if (at >= 0) { used.add(at); m++; }
  }
  let score = 2 * m / (sTok.length + cTok.length);
  if (m === cTok.length) score = Math.max(score, cTok.length >= 2 ? 0.85 : 0.7);   // the whole candidate name appears in the string ("sugar diabetes type 2")
  return score;
}
const bestOf = (sTok, texts) => texts.reduce((b, t) => Math.max(b, similarity(sTok, t)), 0);

// candidates from the bundled dictionary
function fromTerminology(domain, sTok) {
  const cfg = SOURCES[domain], out = [];
  for (const e of Object.values(cfg.dict)) {
    const score = bestOf(sTok, [e.display, ...(e.terms || [])]);
    if (score >= MIN_SCORE) out.push({ system: cfg.system, code: String(e.code), display: e.display, score, source: 'terminology' });
  }
  return out;
}

// candidates from the SNOMED reference tables (dx, pr), when they exist. Lite does not create or load them: a database shared with the
// source app may have them. Each table is optional on its own; fixed, parameterized SELECTs.
const SNOMED_SQL = {
  snomed_dictionary: `SELECT code, display, code_system, patients, in_data, 'dictionary' AS src FROM snomed_dictionary
                   WHERE domain = $2 AND NOT from_enrichment AND sys IN ('snomed', 'other') AND display ILIKE ANY($1::text[]) ORDER BY patients DESC, length(display) LIMIT 200`,
  snomed_concept: `SELECT code, display, NULL::text AS code_system, 0 AS patients, FALSE AS in_data, 'snomed_concept' AS src FROM snomed_concept
                   WHERE display ILIKE ANY($1::text[]) ORDER BY length(display) LIMIT 200`
};
const MISSING = new Set(['42P01', '42703', '42501']);   // no such table or column, or no right to read it
const likeEsc = t => t.replace(/[\\%_]/g, '\\$&');
async function fromSnomed(pool, domain, sTok, state) {
  const keys = [...new Set(sTok.filter(t => t.length >= 3 && !/^\d+$/.test(t)))].sort((a, b) => b.length - a.length).slice(0, 5);
  if (!keys.length) return [];
  const pats = keys.map(k => `%${likeEsc(k)}%`);
  const rows = [];
  for (const [name, sql] of Object.entries(SNOMED_SQL)) {
    if (state.off.has(name)) continue;
    try {
      rows.push(...(await pool.query(sql, name === 'snomed_dictionary' ? [pats, domain] : [pats])).rows);
      state.used = true;
    } catch (e) { if (e && MISSING.has(e.code)) state.off.add(name); else throw e; }
  }
  const out = [];
  for (const x of rows) {
    if (!x.code || !x.display) continue;
    let score = similarity(sTok, x.display);
    if (x.src === 'snomed_concept') score *= 0.9;                                   // kind of concept is unknown: rank below codes seen in this domain's data
    else if (x.in_data) score = Math.min(1, score + 0.02);
    if (score >= MIN_SCORE) out.push({ system: x.code_system || T.SYSTEMS.snomed, code: String(x.code), display: x.display, score, source: x.src, in_data: !!x.in_data });
  }
  return out;
}

// one string -> up to MAX_CANDIDATES distinct codes, best first
async function candidatesFor(pool, domain, key, state) {
  const sTok = tokens(key);
  if (!sTok.length) return [];
  let all = fromTerminology(domain, sTok);
  if (SOURCES[domain].snomed) all = all.concat(await fromSnomed(pool, domain, sTok, state));
  const byCode = new Map();
  for (const c of all) { const k = c.system + '|' + c.code, o = byCode.get(k); if (!o || c.score > o.score || (c.score === o.score && c.source === 'terminology')) byCode.set(k, c); }
  return [...byCode.values()].sort((a, b) => b.score - a.score || (b.in_data ? 1 : 0) - (a.in_data ? 1 : 0) || a.code.localeCompare(b.code)).slice(0, MAX_CANDIDATES)
    .map(c => { const o = { system: c.system, code: c.code, display: c.display, score: Math.round(c.score * 1000) / 1000, source: c.source }; if (c.in_data !== undefined) o.in_data = c.in_data; return o; });
}

async function lookup(pool, { domain, strings } = {}) {
  if (typeof domain !== 'string' || !Object.hasOwn(SOURCES, domain)) throw httpErr(400, `domain must be one of ${Object.keys(SOURCES).join(', ')}`);
  if (!Array.isArray(strings) || !strings.length) throw httpErr(400, 'strings must be a non-empty list');
  if (strings.length > MAX_STRINGS) throw httpErr(400, `at most ${MAX_STRINGS} strings per request (got ${strings.length})`);
  const keys = [], seen = new Set();
  for (const s of strings) {
    if (typeof s !== 'string') throw httpErr(400, 'every string must be text');
    if (s.length > 500) throw httpErr(400, 'a string is longer than 500 characters');
    const k = normKey(s); if (!k || seen.has(k)) continue; seen.add(k); keys.push(k);
  }
  if (!keys.length) throw httpErr(400, 'strings has no usable text');
  const state = { off: new Set(), used: false }, results = [];
  for (const key of keys) {
    const cands = key.length > MAX_LEN ? [] : await candidatesFor(pool, domain, key, state);   // too long to be a name: nothing to match
    results.push({ text_key: key, status: cands.length ? 'candidates' : 'unverified', candidates: cands });
  }
  const withC = results.filter(r => r.candidates.length).length;
  return { domain, results, counts: { strings: results.length, with_candidates: withC, unverified: results.length - withC },
    sources: { terminology: true, snomed: SOURCES[domain].snomed && state.used } };
}


function selftest() {
  const assert = require('assert');
  const missing = () => { let n = 0; return { get n() { return n; }, query: async () => { n++; throw Object.assign(new Error('missing'), { code: '42P01' }); } }; };
  return (async () => {
    const pool = missing();
    let r = await lookup(pool, { domain: 'dx', strings: ['  Sugar   DIABETES ', 'sugar diabetes', 'high bp', 'xyzzy'] });
    assert.deepStrictEqual(r.results.map(x => x.status), ['candidates', 'candidates', 'unverified']);
    assert.strictEqual(r.results[0].candidates[0].code, T.CONDITIONS.diabetes.code);
    assert.strictEqual(pool.n, 2, 'each missing table is asked once'); assert.strictEqual(r.sources.snomed, false);
    for (const [domain, text, want] of [['rx', 'Lipitor', T.MEDICATIONS.atorvastatin], ['ob', 'glycated hemoglobin', T.LABS.hba1c], ['al', 'penicillin allergy', T.ALLERGENS.penicillin],
      ['im', 'flu shot', T.IMMUNIZATIONS.influenza], ['pr', 'colonoscopy (screening)', T.PROCEDURES.colonoscopy]]) {
      assert.strictEqual((await lookup(missing(), { domain, strings: [text] })).results[0].candidates[0].code, want.code, text);
    }
    const seen = [], db = { query: async (sql, p) => { seen.push(sql); return { rows: /snomed_concept/.test(sql) ? [{ code: '29857009', display: 'Chest pain', code_system: null, in_data: false, src: 'snomed_concept' }] : [] }; } };
    r = await lookup(db, { domain: 'dx', strings: ['chest pain'] });
    assert.strictEqual(r.results[0].candidates[0].code, '29857009'); assert.strictEqual(r.sources.snomed, true);
    assert.ok(seen.every(q => !/chest/i.test(q)), 'the string is a bound parameter, never SQL text');
    for (const bad of [{}, { domain: 'constructor', strings: ['a'] }, { domain: 'dx', strings: [] }, { domain: 'dx', strings: [1] }, { domain: 'dx', strings: Array(MAX_STRINGS + 1).fill('a') }]) {
      await assert.rejects(() => lookup(missing(), bad), e => e.status === 400);
    }
    await assert.rejects(() => lookup({ query: async () => { throw new Error('boom'); } }, { domain: 'dx', strings: ['diabetes'] }), /boom/);
    console.log('candidates.js self-test: all checks passed');
  })();
}

module.exports = { lookup, normKey, SOURCES, MAX_STRINGS };
if (require.main === module && process.argv.includes('--selftest')) selftest().catch(e => { console.error(e); process.exit(1); });
