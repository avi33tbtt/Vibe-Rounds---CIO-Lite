'use strict';
// Code enrichment (V3 / V5): codes for records that have text but no source code: coverage report (C01a), candidate codes (C01b), AI proposals (C01c), review routes (C01d, review.js).
// Taken from VibeRounds-Clinical-Analytics-App (analytics.js enrichmentCoverage and text keys, commit 433ff95). Cohorts are left out.
//
//   GET /api/enrichment/coverage?domain=dx|rx|ob|pr|al|im[&population=][&only=uncoded|all][&limit=200][&offset=0]
//        -> { domain, only, scope, totals, strings: [{ text_key, records, patients, source_coded_records, uncoded_records, has_source_code, enrichment }], limit, offset, truncated }
//   Counts and strings only, never patient ids.
//
//   POST /api/enrichment/propose  { domain, strings: [ up to 200 ] } or { domain, topN: 1-200, population? }   (propose.js)
//        -> { ai_generated, domain, model, prompt_version, counts, results: [ { text_key, outcome, code?, system?, display?, assertion?, confidence?, stored } ], stopped? }
//
//   POST /api/enrichment/candidates  { domain, strings: [ up to 100 ] }   (candidates.js)
//        -> { domain, results: [ { text_key, status: 'candidates'|'unverified', candidates: [ { system, code, display, score, source, in_data? } ] } ], counts, sources }
// Read-only transaction on the verified read-only connection.

const { verifyReadOnly } = require('./readonly');
const { buildScope } = require('./custom-views');
const candidates = require('./candidates');
const llm = require('./llm');
const proposals = require('./propose');
const reviews = require('./review');

// ---- text keys: ONE normalisation, to be shared by the coverage report and the V3 / V5 join ----
// text_key = lower-case, trimmed, runs of white space collapsed to one space, at most 500 characters; empty becomes NULL.
const normSql = x => `NULLIF(left(lower(btrim(regexp_replace(COALESCE((${x})::text, ''), '\\s+', ' ', 'g'))), 500), '')`;
const DISPLAY = `j->'code'->'coding'->0->>'display'`;
const CODE_NAME = `COALESCE(NULLIF(j->'code'->>'text', ''), NULLIF(${DISPLAY}, ''))`;
// domain -> scoped view, the name a reviewer sees, and the source code of the record (NULL = not coded)
const ENRICH_DOMAINS = {
  dx: { view: 'dx', name: CODE_NAME, src: `NULLIF(btrim(code), '')` },
  rx: { view: 'rx', name: `COALESCE(NULLIF(j->'medicationCodeableConcept'->>'text', ''), NULLIF(j->'medicationCodeableConcept'->'coding'->0->>'display', ''), NULLIF(j->'medicationReference'->>'display', ''))`, src: `NULLIF(btrim(code), '')` },
  ob: { view: 'ob', name: CODE_NAME, src: `NULLIF(btrim(code), '')` },
  pr: { view: 'pr', name: CODE_NAME, src: `NULLIF(btrim(code), '')` },
  al: { view: 'al', name: `COALESCE(NULLIF(substance, ''), ${CODE_NAME})`, src: `NULLIF(btrim(j->'code'->'coding'->0->>'code'), '')` },
  im: { view: 'im', name: `COALESCE(NULLIF(j->'vaccineCode'->>'text', ''), NULLIF(j->'vaccineCode'->'coding'->0->>'display', ''))`, src: `NULLIF(btrim(code), '')` }
};

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const one = v => (Array.isArray(v) ? v[0] : v);
const int = (v, lo, hi, def) => { const x = parseInt(one(v), 10); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : def; };

async function coverage(db, query) {
  const domain = String(one(query.domain) || ''), only = String(one(query.only) || 'uncoded');
  if (!Object.hasOwn(ENRICH_DOMAINS, domain)) throw bad('domain must be one of ' + Object.keys(ENRICH_DOMAINS).join(', '));
  if (!['uncoded', 'all'].includes(only)) throw bad("only must be 'uncoded' or 'all'");
  const limit = int(query.limit, 1, 2000, 200), offset = int(query.offset, 0, 10000000, 0);
  const d = ENRICH_DOMAINS[domain], population = one(query.population);
  const ctx = await buildScope(db, typeof population === 'string' ? population : '');
  // An enrichment counts only when a person approved or edited it, it is confirmed, and it carries a code
  const head = `${ctx.with}, rec AS (SELECT patient_id, ${normSql(d.name)} AS text_key, (${d.src}) IS NOT NULL AS has_src FROM ${d.view}),
    enr AS (SELECT text_key, system, code, display, assertion, status, confidence::float8 AS confidence FROM code_enrichment WHERE domain = $1),
    jn AS (SELECT r.patient_id, r.text_key, r.has_src, e.system, e.code, e.display, e.assertion, e.status, e.confidence,
             COALESCE(e.status IN ('approved', 'edited') AND e.assertion = 'confirmed' AND btrim(e.code) <> '', false) AS enr_ok
           FROM rec r LEFT JOIN enr e ON e.text_key = r.text_key)`;
  const t = (await db.query(`${head} SELECT count(*)::int AS records, count(DISTINCT patient_id)::int AS patients, count(*) FILTER (WHERE has_src)::int AS by_source,
      count(*) FILTER (WHERE NOT has_src AND enr_ok)::int AS by_enrichment, count(*) FILTER (WHERE NOT has_src AND NOT enr_ok)::int AS uncoded,
      count(*) FILTER (WHERE NOT has_src AND text_key IS NULL)::int AS uncoded_no_text, count(DISTINCT text_key) FILTER (WHERE NOT has_src)::int AS uncoded_strings FROM jn`, [domain])).rows[0];
  const st = (await db.query(`${head} SELECT text_key, count(*)::int AS records, count(DISTINCT patient_id)::int AS patients, count(*) FILTER (WHERE has_src)::int AS source_coded_records,
      count(*) FILTER (WHERE NOT has_src)::int AS uncoded_records, max(system) AS system, max(code) AS code, max(display) AS display, max(assertion) AS assertion, max(status) AS status, max(confidence) AS confidence
      FROM jn WHERE text_key IS NOT NULL GROUP BY text_key ${only === 'uncoded' ? 'HAVING count(*) FILTER (WHERE NOT has_src) > 0' : ''}
      ORDER BY ${only === 'uncoded' ? 'count(*) FILTER (WHERE NOT has_src)' : 'count(*)'} DESC, text_key LIMIT $2 OFFSET $3`, [domain, limit + 1, offset])).rows;
  const pct = x => (t.records ? Math.round(1000 * x / t.records) / 10 : 0);
  return {
    domain, only, scope: { patients: ctx.patients, batches: ctx.batches, asOf: ctx.asOf },
    totals: { records: t.records, patients: t.patients, coded_by_source: t.by_source, coded_by_enrichment: t.by_enrichment, still_uncoded: t.uncoded, uncoded_without_text: t.uncoded_no_text,
      uncoded_strings: t.uncoded_strings, pct_by_source: pct(t.by_source), pct_by_enrichment: pct(t.by_enrichment), pct_still_uncoded: pct(t.uncoded) },
    strings: st.slice(0, limit).map(r => ({ text_key: r.text_key, records: r.records, patients: r.patients, source_coded_records: r.source_coded_records, uncoded_records: r.uncoded_records,
      has_source_code: r.source_coded_records > 0,
      enrichment: r.status ? { status: r.status, assertion: r.assertion, system: r.system, code: r.code, display: r.display, confidence: r.confidence } : null })),
    limit, offset, truncated: st.length > limit
  };
}

// readPool is a pool, or a function returning it (the pool may be made after start-up)
function register(app, readPoolOrGetter, pool) {
  const getPool = typeof readPoolOrGetter === 'function' ? readPoolOrGetter : () => readPoolOrGetter;
  // Reference tables only, so the main connection (the read-only role has no right to the optional snomed_* tables)
  app.post('/api/enrichment/candidates', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await candidates.lookup(pool, req.body || {})) }); }
    catch (e) {
      console.error('Enrichment candidates failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'Candidate lookup failed' });
    }
  });
  // Runs work(client) inside a read-only transaction on the verified read-only connection
  async function readOnly(work) {
    const client = await (await verifyReadOnly(getPool())).connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL statement_timeout = 60000');
      return await work(client);
    } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
  }

  // Writes 'proposed' rows, so it uses the main connection; the data is still read through the read-only one
  app.post('/api/enrichment/propose', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const body = proposals.cleanBody(req.body);   // validated before anything is sent
      const cfg = llm.getConfig();
      if (!cfg.apiKey || !cfg.model) throw bad('Save an API key and a model in "AI settings" first.');
      const uncovered = (domain, population) => readOnly(c => coverage(c, { domain, population, only: 'uncoded', limit: proposals.TOPN_POOL }));
      const r = await proposals.propose({ pool, uncovered, cfg, timeoutMs: proposals.TIMEOUT_MS }, body);
      res.json({ success: true, ai_generated: true, domain: body.domain, model: cfg.model, prompt_version: proposals.PROMPT_VERSION, ...r });
    } catch (e) {
      console.error('Enrichment propose failed:', e.status ? e.message : (e.code || 'error'));   // never the key or the strings
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'Proposing codes failed' });
    }
  });

  // Review decisions and the agreement report use the main connection (they write, or read only code_enrichment)
  reviews.register(app, pool);

  app.get('/api/enrichment/coverage', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await readOnly(c => coverage(c, req.query))) }); }
    catch (e) {
      console.error('Enrichment coverage failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'Enrichment coverage failed' });
    }
  });
}

module.exports = { register, coverage, normSql, ENRICH_DOMAINS };
