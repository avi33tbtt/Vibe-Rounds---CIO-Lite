'use strict';
// Review of code enrichment (C01d): approve / edit / reject, bulk approve by confidence, reviewer versus AI agreement.
// Taken from VibeRounds-Clinical-Analytics-App (evidence.js, enrichReview, commit 433ff95). Lite has no audit log and no concept cache.
//
//   PUT  /api/enrichment/:domain/:key   { action: 'approve' | 'edit' | 'reject', assertion?, system?, code?, display? }   (key = text_key, URL-encoded)
//   POST /api/enrichment/bulk-approve   { domain, minConfidence: 0.5-1, strings?: [keys], dryRun?: true }   (confirmed assertions only)
//   GET  /api/enrichment/agreement?domain=dx|rx|ob|pr|al|im|all[&list=0-200]   counts and strings only
// Self-test (no database, no network):  node review.js --selftest

const DOMAINS = ['dx', 'rx', 'ob', 'pr', 'al', 'im'], ASSERT = ['confirmed', 'suspected', 'negated'], ACTIONS = ['approve', 'edit', 'reject'];
const CAPTURE = `llm_pick = COALESCE(code_enrichment.llm_pick, CASE WHEN code_enrichment.status = 'proposed' AND code_enrichment.model IS NOT NULL THEN jsonb_build_object('system', code_enrichment.system, 'code', code_enrichment.code, 'display', code_enrichment.display, 'assertion', code_enrichment.assertion, 'confidence', code_enrichment.confidence) END)`;
const SYS = { dx: 'http://snomed.info/sct', pr: 'http://snomed.info/sct', al: 'http://snomed.info/sct', rx: 'http://www.nlm.nih.gov/research/umls/rxnorm', ob: 'http://loinc.org', im: 'http://hl7.org/fhir/sid/cvx' };
const CODE_OK = /^[0-9A-Za-z][0-9A-Za-z.\-]{0,39}$/;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const isPlain = o => o !== null && typeof o === 'object' && !Array.isArray(o) && [Object.prototype, null].includes(Object.getPrototypeOf(o));
const normKey = v => { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 500); return t || null; };
const who = req => String((req.user && req.user.email) || 'unknown').slice(0, 255);
const missing = e => e && e.code === '42P01' ? bad('The code_enrichment table does not exist yet: restart the server so the schema is created', 503) : e && e.code === '42703' ? bad('The code_enrichment table lacks the llm_pick / bulk_approved columns: restart the server so the schema is updated', 503) : e;
const domainOf = d => { if (typeof d !== 'string' || !DOMAINS.includes(d)) throw bad(`domain must be one of ${DOMAINS.join(', ')}`); return d; };
const assertOf = a => { if (a === undefined || a === null || a === '') return null; if (typeof a !== 'string' || !ASSERT.includes(a)) throw bad(`assertion must be one of ${ASSERT.join(', ')}`); return a; };

function cleanReview(domain, key, b) {
  domainOf(domain);
  const k = normKey(key); if (!k) throw bad('The string is empty');
  if (!isPlain(b)) throw bad('Request body must be a JSON object');
  if (typeof b.action !== 'string' || !ACTIONS.includes(b.action)) throw bad(`action must be one of ${ACTIONS.join(', ')}`);
  const out = { domain, key: k, action: b.action, assertion: assertOf(b.assertion) };
  if (b.action === 'edit') {
    const system = b.system === undefined || b.system === null || b.system === '' ? SYS[domain] : b.system;
    if (system !== SYS[domain]) throw bad(`system for ${domain} must be ${SYS[domain]}`);
    if (typeof b.code !== 'string' || !CODE_OK.test(b.code.trim())) throw bad('code is missing or not a valid code');
    if (typeof b.display !== 'string' || !b.display.trim()) throw bad('display (the name of the code) is required');
    out.system = system; out.code = b.code.trim(); out.display = b.display.replace(/\s+/g, ' ').trim().slice(0, 500);
  }
  return out;
}

async function review(pool, req, by) {
  const { domain, key, action, assertion } = req;
  try {
    if (action === 'edit') {
      const r = await pool.query(`INSERT INTO code_enrichment (domain, text_key, system, code, display, assertion, status, reviewed_by, reviewed_at)
        VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'confirmed'), 'edited', $7, NOW())
        ON CONFLICT (domain, text_key) DO UPDATE SET system = EXCLUDED.system, code = EXCLUDED.code, display = EXCLUDED.display,
          assertion = COALESCE($6, code_enrichment.assertion), ${CAPTURE}, bulk_approved = FALSE, status = 'edited', reviewed_by = $7, reviewed_at = NOW(), updated_at = NOW()
        RETURNING *`, [domain, key, req.system, req.code, req.display, assertion, by]);
      return r.rows[0];
    }
    if (action === 'reject') {
      const r = await pool.query(`INSERT INTO code_enrichment (domain, text_key, assertion, status, reviewed_by, reviewed_at)
        VALUES ($1, $2, COALESCE($3, 'confirmed'), 'rejected', $4, NOW())
        ON CONFLICT (domain, text_key) DO UPDATE SET assertion = COALESCE($3, code_enrichment.assertion), ${CAPTURE}, bulk_approved = FALSE, status = 'rejected', reviewed_by = $4, reviewed_at = NOW(), updated_at = NOW()
        RETURNING *`, [domain, key, assertion, by]);
      return r.rows[0];
    }
    // approve: only a stored proposal that carries a code
    const r = await pool.query(`UPDATE code_enrichment SET ${CAPTURE}, bulk_approved = FALSE, status = 'approved', assertion = COALESCE($3, assertion), reviewed_by = $4, reviewed_at = NOW(), updated_at = NOW()
      WHERE domain = $1 AND text_key = $2 AND code IS NOT NULL AND system IS NOT NULL RETURNING *`, [domain, key, assertion, by]);
    if (r.rows[0]) return r.rows[0];
    const ex = await pool.query('SELECT 1 FROM code_enrichment WHERE domain = $1 AND text_key = $2', [domain, key]);
    throw ex.rows.length ? bad('This string has no code yet: choose one and use edit', 409) : bad('This string has no proposal yet: propose or choose a code first', 404);
  } catch (e) { throw missing(e); }
}

function cleanBulk(b) {
  if (!isPlain(b)) throw bad('Request body must be a JSON object');
  const domain = domainOf(b.domain), c = b.minConfidence;
  if (typeof c !== 'number' || !Number.isFinite(c) || c < 0.5 || c > 1) throw bad('minConfidence must be a number from 0.5 to 1');
  let strings = null;
  if (b.strings !== undefined) {
    if (!Array.isArray(b.strings) || !b.strings.length || b.strings.length > 2000 || b.strings.some(s => typeof s !== 'string')) throw bad('strings must be a list of 1 to 2000 texts');
    strings = [...new Set(b.strings.map(normKey).filter(Boolean))];
  }
  if (b.dryRun !== undefined && typeof b.dryRun !== 'boolean') throw bad('dryRun must be true or false');
  return { domain, minConfidence: c, strings, dryRun: !!b.dryRun };
}

async function bulk(pool, b, by) {
  const where = `domain = $1 AND status = 'proposed' AND code IS NOT NULL AND system IS NOT NULL AND assertion = 'confirmed' AND confidence >= $2 AND ($3::text[] IS NULL OR text_key = ANY($3::text[]))`;
  const p = [b.domain, b.minConfidence, b.strings];
  try {
    if (b.dryRun) return { dryRun: true, matching: Number((await pool.query(`SELECT count(*) AS n FROM code_enrichment WHERE ${where}`, p)).rows[0].n) };
    const r = await pool.query(`UPDATE code_enrichment SET ${CAPTURE}, bulk_approved = TRUE, status = 'approved', reviewed_by = $4, reviewed_at = NOW(), updated_at = NOW() WHERE ${where} RETURNING text_key`, [...p, by]);
    return { dryRun: false, approved: r.rows.length };
  } catch (e) { throw missing(e); }
}

// ---- agreement report (chunk 13)
const BANDS = ['ge_0.9', '0.7_0.9', 'lt_0.7', 'no_pick'];
function cleanAgreement(q) {
  q = q || {};
  const d = q.domain === undefined || q.domain === '' ? 'all' : q.domain;
  if (d !== 'all') domainOf(d);
  let list = 25;
  if (q.list !== undefined && q.list !== '') { const n = Number(q.list); if (!Number.isInteger(n) || n < 0 || n > 200) throw bad('list must be a whole number from 0 to 200'); list = n; }
  return { domain: d === 'all' ? null : d, list };
}
// Rows the model proposed and a person has since decided one by one. `outcome` is computed in SQL from the stored pick, never from patient data.
const AGREE_CTE = `WITH r AS (
    SELECT domain, text_key, status, assertion, system, code, display, bulk_approved, llm_pick,
           (llm_pick->>'code') IS NOT NULL AS picked, NULLIF(llm_pick->>'confidence', '')::numeric AS conf
      FROM code_enrichment WHERE model IS NOT NULL AND llm_pick IS NOT NULL AND ($1::text IS NULL OR domain = $1)
  ), c AS (
    SELECT *, CASE
        WHEN status = 'approved' THEN 'agree'
        WHEN status = 'edited' AND picked AND code = llm_pick->>'code' THEN 'agree'
        WHEN status = 'edited' AND picked THEN 'changed'
        WHEN status = 'edited' THEN 'filled'
        WHEN status = 'rejected' AND picked THEN 'rejected'
        ELSE 'both_none' END AS outcome,
      CASE WHEN NOT picked OR conf IS NULL THEN 'no_pick' WHEN conf >= 0.9 THEN 'ge_0.9' WHEN conf >= 0.7 THEN '0.7_0.9' ELSE 'lt_0.7' END AS band
    FROM r WHERE status IN ('approved', 'edited', 'rejected') AND NOT bulk_approved
  )`;
const pct1 = (a, n) => n ? Math.round(1000 * a / n) / 10 : null;
async function agreement(pool, o) {
  const p = [o.domain], num = v => Number(v) || 0;
  try {
    const tot = (await pool.query(`${AGREE_CTE} SELECT count(*)::int AS reviewed, count(*) FILTER (WHERE outcome = 'agree')::int AS agree, count(*) FILTER (WHERE outcome = 'changed')::int AS changed,
        count(*) FILTER (WHERE outcome = 'rejected')::int AS rejected, count(*) FILTER (WHERE outcome = 'filled')::int AS filled, count(*) FILTER (WHERE outcome = 'both_none')::int AS both_none,
        count(*) FILTER (WHERE status IN ('approved', 'edited') AND picked AND assertion IS DISTINCT FROM llm_pick->>'assertion')::int AS assertion_changed FROM c`, p)).rows[0] || {};
    const bands = (await pool.query(`${AGREE_CTE} SELECT band, count(*)::int AS n, count(*) FILTER (WHERE outcome IN ('agree', 'both_none'))::int AS agreed, count(*) FILTER (WHERE outcome = 'changed')::int AS changed,
        count(*) FILTER (WHERE outcome = 'rejected')::int AS rejected, count(*) FILTER (WHERE outcome = 'filled')::int AS filled FROM c GROUP BY band`, p)).rows;
    const doms = o.domain ? [] : (await pool.query(`${AGREE_CTE} SELECT domain, count(*)::int AS n, count(*) FILTER (WHERE outcome IN ('agree', 'both_none'))::int AS agreed FROM c GROUP BY domain ORDER BY domain`, p)).rows;
    const other = (await pool.query(`SELECT count(*) FILTER (WHERE bulk_approved AND status = 'approved')::int AS bulk_approved, count(*) FILTER (WHERE status = 'proposed')::int AS awaiting_review,
        count(*) FILTER (WHERE status IN ('approved', 'edited', 'rejected') AND model IS NOT NULL AND llm_pick IS NULL)::int AS pick_not_recorded FROM code_enrichment WHERE model IS NOT NULL AND ($1::text IS NULL OR domain = $1)`, p)).rows[0] || {};
    const list = o.list ? (await pool.query(`${AGREE_CTE} SELECT domain, text_key, outcome, status, conf::float8 AS confidence, llm_pick->>'code' AS llm_code, llm_pick->>'display' AS llm_display, llm_pick->>'assertion' AS llm_assertion,
        code AS final_code, display AS final_display, assertion AS final_assertion FROM c WHERE outcome NOT IN ('agree', 'both_none') ORDER BY conf DESC NULLS LAST, domain, text_key LIMIT $2`, [o.domain, o.list])).rows : [];
    const n = num(tot.reviewed), agreed = num(tot.agree) + num(tot.both_none);
    return {
      domain: o.domain || 'all',
      totals: { reviewed: n, agree: num(tot.agree), both_none: num(tot.both_none), changed: num(tot.changed), rejected: num(tot.rejected), filled: num(tot.filled), agreement_pct: pct1(agreed, n), assertion_changed: num(tot.assertion_changed) },
      by_confidence: BANDS.map(b => { const x = bands.find(r => r.band === b) || {}, k = num(x.n); return { band: b, reviewed: k, agreed: num(x.agreed), changed: num(x.changed), rejected: num(x.rejected), filled: num(x.filled), agreement_pct: pct1(num(x.agreed), k) }; }),
      by_domain: doms.map(r => ({ domain: r.domain, reviewed: num(r.n), agreed: num(r.agreed), agreement_pct: pct1(num(r.agreed), num(r.n)) })),
      excluded: { bulk_approved: num(other.bulk_approved), awaiting_review: num(other.awaiting_review), pick_not_recorded: num(other.pick_not_recorded) },
      disagreements: list.map(r => ({ ...r, confidence: r.confidence === null ? null : Number(r.confidence) }))
    };
  } catch (e) { throw missing(e); }
}

function register(app, pool) {
  const fail = (res, what, err) => { console.error(`${what} failed:`, err.status ? err.message : (err.code || 'error')); res.status(err.status || 500).json({ success: false, error: err.status ? err.message : `${what} failed` }); };
  app.put('/api/enrichment/:domain/:key', async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); const q = cleanReview(req.params.domain, req.params.key, req.body); res.json({ success: true, row: await review(pool, q, who(req)) }); }
    catch (err) { fail(res, 'Enrichment review', err); }
  });
  app.post('/api/enrichment/bulk-approve', async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); res.json({ success: true, ...(await bulk(pool, cleanBulk(req.body), who(req))) }); }
    catch (err) { fail(res, 'Bulk approve', err); }
  });
  app.get('/api/enrichment/agreement', async (req, res) => {
    try { res.set('Cache-Control', 'no-store'); const one = v => (Array.isArray(v) ? v[0] : v), q = req.query || {}; res.json({ success: true, ...(await agreement(pool, cleanAgreement({ domain: one(q.domain), list: one(q.list) }))) }); }
    catch (err) { fail(res, 'Enrichment agreement', err); }
  });
}

function selftest() {
  const assert = require('assert');
  assert.deepStrictEqual(cleanReview('dx', '  Sugar   DIABETES ', { action: 'approve' }), { domain: 'dx', key: 'sugar diabetes', action: 'approve', assertion: null });
  assert.strictEqual(cleanReview('rx', 'a', { action: 'edit', code: '860975', display: 'Metformin' }).system, SYS.rx);
  for (const [d, k, b] of [['zz', 'a', { action: 'approve' }], ['dx', ' ', { action: 'approve' }], ['dx', 'a', null], ['dx', 'a', { action: 'nope' }],
    ['dx', 'a', { action: 'edit', display: 'x' }], ['dx', 'a', { action: 'edit', code: '1' }], ['dx', 'a', { action: 'edit', code: '1', display: 'x', system: SYS.rx }]]) assert.throws(() => cleanReview(d, k, b), e => e.status === 400);
  assert.deepStrictEqual(cleanBulk({ domain: 'dx', minConfidence: 0.9 }), { domain: 'dx', minConfidence: 0.9, strings: null, dryRun: false });
  for (const b of [null, { domain: 'dx' }, { domain: 'dx', minConfidence: 0.4 }, { domain: 'dx', minConfidence: '0.9' }, { domain: 'dx', minConfidence: 0.9, strings: [] }]) assert.throws(() => cleanBulk(b), e => e.status === 400);
  assert.deepStrictEqual(cleanAgreement({}), { domain: null, list: 25 });
  for (const q of [{ domain: 'zz' }, { list: '201' }]) assert.throws(() => cleanAgreement(q), e => e.status === 400);
  console.log('review.js self-test: all checks passed');
}

module.exports = { register, cleanReview, cleanBulk, cleanAgreement, review, bulk, agreement };
if (require.main === module && process.argv.includes('--selftest')) selftest();
