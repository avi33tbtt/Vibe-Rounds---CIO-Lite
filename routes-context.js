'use strict';
// Context suggestions: the routes (PLAN.md "Context suggestions"; the prompt and the reply checks are in context.js).
//
//   GET  /api/context/diagnoses?batchId=&q=  -> { diagnoses: [{ system, code, display, patients }], truncated }
//   POST /api/ai/context/suggest { system, code, batchId? }
//     -> { success, ai_generated: true, diagnosis: { system, code, display, patients }, elements, pathways, dropped,
//          droppedCount, cohort: { id, name } | null, model, provider }
//        Each element, pathway and step also has status: ready | partial | unavailable ("not in this data"), with reasons.
//   POST /api/context/run { suggestion: { diagnosis: { system, code }, element } or { diagnosis, pathway: { name, steps } },
//        batchId?, drilldown? }  -> { success, diagnosis, kind, name, runs: [{ template_id, ...template run } or
//        { template_id, error }], cohort }
//        The suggestion comes back from the browser, so it is checked again: codes, template ids and settings. It names
//        templates and values, never SQL. A step that cannot run is reported in its place; the others still run.
//
// The model gets the diagnosis (its name read from the data, not from the browser) and the template catalog: no patient
// data and no counts. The status is worked out afterwards, here, on the read-only connection. An active cohort wins over
// batchId. Suggestions are not stored.
//
// Self-test: node routes-context.js --selftest
const crypto = require('crypto');
const llm = require('./llm');
const cohorts = require('./cohort-store');
const C = require('./context');
const T = require('./routes-templates');
const options = require('./tpl-options');
const { buildScope } = require('./custom-views');
const { verifyReadOnly } = require('./readonly');
const { load: loadRanges } = require('./routes-ranges');

const TRIES = 3, TOKENS = 12000, LIST_LIMIT = 200, MODEL_MS = 150000, JOB_KEEP_MS = 15 * 60000, MAX_JOBS = 20;
const SNOMED = 'http://snomed.info/sct';
// Coded findings recorded as observations: a coded value (valueCodeableConcept), else an observation whose own code is SNOMED CT
const FINDINGS = `f AS (SELECT patient_id,
    coalesce(j->'valueCodeableConcept'->'coding'->0->>'code', CASE WHEN code_system = '${SNOMED}' THEN btrim(code) END) AS code,
    CASE WHEN j->'valueCodeableConcept'->'coding'->0->>'code' IS NOT NULL THEN j->'valueCodeableConcept'->'coding'->0->>'system' ELSE code_system END AS system,
    CASE WHEN j->'valueCodeableConcept'->'coding'->0->>'code' IS NOT NULL THEN j->'valueCodeableConcept'->'coding'->0->>'display' ELSE j->'code'->'coding'->0->>'display' END AS name
  FROM ob WHERE j->'valueCodeableConcept'->'coding'->0->>'code' IS NOT NULL OR (code_system = '${SNOMED}' AND value IS NULL))`;

async function listFindings(db, batchId, q, cohort) {
  const scope = await buildScope(db, batchId, null, cohort);
  const search = String(q || '').trim().slice(0, 100), like = '%' + search.replace(/[\\%_]/g, c => '\\' + c) + '%';
  return (await db.query(`${scope.with}, ${FINDINGS}
SELECT system, code, mode() WITHIN GROUP (ORDER BY name) AS display, count(DISTINCT patient_id)::int AS patients FROM f
WHERE code IS NOT NULL AND (code ILIKE $1 OR coalesce(name, '') ILIKE $1) GROUP BY 1, 2 ORDER BY 4 DESC, 2 LIMIT ${LIST_LIMIT}`, [like])).rows.map(x => ({ ...x, kind: 'finding' }));
}
const HOPELESS = /Unauthorized|Forbidden|Payment required|Model not found|Rate limited/;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

// template domain -> the scoped view (custom-views.js) and its date column
const VIEWS = {
  observation: { view: 'ob', date: 'effective_date' }, diagnosis: { view: 'dx', date: 'onset_date' },
  medication: { view: 'rx', date: 'prescribed_date' }, procedure: { view: 'pr', date: 'performed_date' },
  immunization: { view: 'im', date: 'occurrence_date' }
};
const SAME = n => `btrim(code) = $${n}::text AND code_system IS NOT DISTINCT FROM $${n + 1}::text`;

async function readOnly(getPool, work) {
  const client = await (await verifyReadOnly(getPool())).connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query('SET LOCAL statement_timeout = 60000');
    return await work(client);
  } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
}

// The picked diagnosis as the data has it: patients, and the most common name of the code
async function findDiagnosis(db, batchId, dx, cohort) {
  if (dx.typed) return { ...dx, patients: 0 };   // a term the person typed: it names no record
  const scope = await buildScope(db, batchId, null, cohort);
  if (dx.kind === 'finding') {
    const f = (await db.query(`${scope.with}, ${FINDINGS}
SELECT count(DISTINCT patient_id)::int AS patients, mode() WITHIN GROUP (ORDER BY name) AS display FROM f WHERE code = $1 AND system IS NOT DISTINCT FROM $2::text`, [dx.code, dx.system])).rows[0];
    if (!f || !f.patients) throw bad('No patient in this data has that finding.', 404);
    return { system: dx.system, code: dx.code, kind: 'finding', display: f.display || null, patients: f.patients };
  }
  const r = (await db.query(`${scope.with}
SELECT count(DISTINCT patient_id)::int AS patients, mode() WITHIN GROUP (ORDER BY coalesce(j->'code'->'coding'->0->>'display', j->'code'->>'text')) AS display
FROM dx WHERE ${SAME(1)}`, [dx.code, dx.system])).rows[0];
  if (!r || !r.patients) throw bad('No patient in this data has that diagnosis.', 404);
  return { system: dx.system, code: dx.code, display: r.display || null, patients: r.patients };
}

// What the data holds for the codes of one suggestion set; each code is read once
function lookup(db, scope, dx) {
  const made = new Map();
  return concept => {
    const key = [concept.domain, concept.system, concept.code].join('|');
    if (made.has(key)) return made.get(key);
    const V = VIEWS[concept.domain];
    const read = async () => {
      if (!V) return null;
      const obs = concept.domain === 'observation';
      // the patients the suggestion is about; a typed term covers everyone ($1 and $2 are then both null)
      const dxp = dx.typed ? 'dxp AS (SELECT patient_id FROM p WHERE coalesce($1::text, $2::text) IS NULL)'
        : dx.kind === 'finding' ? `${FINDINGS}, dxp AS (SELECT patient_id FROM f WHERE code = $1::text AND system IS NOT DISTINCT FROM $2::text)`
        : `dxp AS (SELECT patient_id FROM dx WHERE ${SAME(1)})`;
      const values = [dx.code, dx.system, concept.code, concept.system];
      const r = (await db.query(`${scope.with}, ${dxp}
SELECT count(DISTINCT patient_id)::int AS patients, count(DISTINCT patient_id) FILTER (WHERE patient_id IN (SELECT patient_id FROM dxp))::int AS together,
  count(*) FILTER (WHERE patient_id IN (SELECT patient_id FROM dxp))::int AS records,
  count(${V.date}) FILTER (WHERE patient_id IN (SELECT patient_id FROM dxp))::int AS dated${obs ? `,
  count(value) FILTER (WHERE patient_id IN (SELECT patient_id FROM dxp))::int AS numbers` : ''}
FROM ${V.view} WHERE ${SAME(3)}`, values)).rows[0];
      // units of the numeric results of the patients with the diagnosis, most used first
      r.units = !obs ? [] : (await db.query(`${scope.with}, ${dxp}
SELECT btrim(unit) AS unit FROM ob WHERE ${SAME(3)} AND value IS NOT NULL AND btrim(unit) <> '' AND patient_id IN (SELECT patient_id FROM dxp)
GROUP BY 1 ORDER BY count(*) DESC, 1`, values)).rows.map(x => x.unit);
      return r;
    };
    const p = read();
    made.set(key, p);
    return p;
  };
}

const RANK = { ready: 0, partial: 1, unavailable: 2 };
const state = () => {
  const out = { status: 'ready', reasons: [] };
  out.add = (status, reason) => {
    if (RANK[status] > RANK[out.status]) out.status = status;
    if (reason && !out.reasons.includes(reason)) out.reasons.push(reason);
  };
  return out;
};
const done = s => ({ status: s.status, reasons: s.reasons });
const named = c => c.display || c.code;

// One code against the data -> adds to s
function judge(s, concept, found) {
  if (!found) return;
  const who = named(concept);
  if (!found.patients) return s.add('unavailable', `${who} is not in this data.`);
  if (!found.together) {
    // a comparison of two diagnoses still answers: nobody has both
    return s.add(concept.domain === 'diagnosis' ? 'partial' : 'unavailable', `${who} is recorded, but not for any patient with this diagnosis.`);
  }
  if (found.dated < found.records) s.add('partial', `${found.records - found.dated} of ${found.records} records of ${who} have no date.`);
}
// A test also needs numbers and a unit -> the unit to use, or null
function judgeUnit(s, concept, found, wanted) {
  if (!found || !found.together) return wanted || null;
  if (!found.units.length) { s.add('unavailable', `${named(concept)} has no numeric results with a unit.`); return wanted || null; }
  const unit = found.units.includes(wanted) ? wanted : found.units[0];
  if (wanted && unit !== wanted) s.add('partial', `The data records ${named(concept)} in ${unit}, not ${wanted}: ${unit} is used.`);
  else if (found.units.length > 1) s.add('partial', `${named(concept)} is recorded in ${found.units.length} units; ${unit} is used.`);
  if (found.numbers < found.records) s.add('partial', `${found.records - found.numbers} of ${found.records} results of ${named(concept)} have no number.`);
  return unit;
}

async function elementStatus(element, find) {
  const concept = { domain: C.RESOURCES[element.resource].domain, system: element.system, code: element.code, display: element.display };
  const s = state(), found = await find(concept);
  judge(s, concept, found);
  const unit = element.resource === 'Observation' ? judgeUnit(s, concept, found, element.unit) : element.unit;
  return { ...element, unit, ...done(s) };
}

async function stepStatus(step, find, { dx, defs, caps, preview }) {
  const def = defs.find(d => d.id === step.template_id), s = state();
  const need = options.status(def, caps);
  need.reasons.forEach(r => s.add(need.status, r));
  const parameters = { ...step.parameters };
  let test = null;
  for (const [name, value] of Object.entries(parameters)) {
    const list = (Array.isArray(value) ? value : [value]).filter(c => c && typeof c === 'object' && c.code && c.domain);
    if (!list.length) continue;
    const each = [];
    for (const c of list) {
      const one = state(), found = await find(c);
      judge(one, c, found);
      if (c.domain === 'observation') test = { concept: c, found };
      each.push(one);
    }
    // several codes in one setting: missing only if all of them are
    const all = each.every(o => o.status === 'unavailable');
    each.forEach(o => o.reasons.forEach(r => s.add(o.status === 'unavailable' && !all ? 'partial' : o.status, r)));
  }
  let english = step.english;
  if (test && Object.hasOwn(def.params || {}, 'unit')) {
    const unit = judgeUnit(s, test.concept, test.found, parameters.unit);
    if (unit) parameters.unit = unit;
    const r = preview(C.specFor(dx, { parameters, population: 'diagnosis' }, def));
    if (r.errors.length) s.add('unavailable', r.errors[0].message);
    else english = r.english;
  }
  const { needs_unit, ...rest } = step;
  return { ...rest, parameters, english, ...(needs_unit && !parameters.unit ? { needs_unit } : {}), ...done(s) };
}

// The cleaned reply with a status on every element, step and pathway
async function addStatus(db, { batchId, cohort, dx, reply, defs, preview }) {
  const scope = await buildScope(db, batchId, null, cohort);
  const caps = await options.capabilities(db, batchId, cohort);
  const find = lookup(db, scope, dx);
  const elements = [], pathways = [];
  // one at a time: one database connection
  for (const e of reply.elements) elements.push(await elementStatus(e, find));
  for (const p of reply.pathways) {
    const steps = [];
    for (const step of p.steps) steps.push(await stepStatus(step, find, { dx, defs, caps, preview }));
    const s = state(), missing = steps.filter(x => x.status === 'unavailable').length;
    if (missing === steps.length) s.add('unavailable');
    else if (steps.some(x => x.status !== 'ready')) s.add('partial');
    steps.forEach(x => x.reasons.forEach(r => s.add(s.status, r)));
    pathways.push({ ...p, steps, ...done(s) });
  }
  // what can run comes first (the sort keeps the model's own order within each group)
  const rank = x => RANK[x.status];
  elements.sort((a, b) => rank(a) - rank(b)); pathways.sort((a, b) => rank(a) - rank(b));
  return { elements, pathways, dropped: reply.dropped };
}

// The suggestion sent back to be run -> { kind, name, steps: [{ template_id, parameters, population }], element? }
function cleanSuggestion(suggestion, dx, defs) {
  const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!plain(suggestion)) throw bad('Send a suggestion to run.');
  const { element, pathway } = suggestion;
  if (plain(element) === plain(pathway)) throw bad('Send one element or one pathway.');
  if (element) {
    const c = C.checkCode(element.resource, element);
    if (c.error) throw bad('Element: ' + c.error);
    const clean = { resource: element.resource, ...c, unit: typeof element.unit === 'string' && element.unit.length <= 20 ? element.unit : null };
    return { kind: 'element', name: clean.display || clean.code, element: clean, steps: C.elementSpecs(dx, clean, clean.unit) };
  }
  const steps = pathway.steps;
  if (!Array.isArray(steps) || !steps.length || steps.length > C.LIM.STEPS) throw bad(`A pathway has 1 to ${C.LIM.STEPS} steps.`);
  return { kind: 'pathway', name: typeof pathway.name === 'string' ? pathway.name.slice(0, C.LIM.NAME) : 'Pathway', steps: steps.map(s => {
    const def = plain(s) && defs.find(d => d.id === s.template_id && (d.population || []).includes('diagnosis'));
    if (!def) throw bad('A step names a template that cannot be run for a diagnosis.');
    // only the template's own settings, without the analyst's filters (as when the suggestion was checked)
    const parameters = Object.fromEntries(Object.entries(plain(s.parameters) ? s.parameters : {}).filter(([k]) => Object.hasOwn(def.params || {}, k) && !/^(gender|age_)/.test(k)));
    return { template_id: def.id, parameters, population: 'diagnosis' };
  }) };
}

// A test with no unit takes the one the data uses (an element's unit is kept only if the data has it)
async function fillUnits(db, { batchId, cohort, dx, plan, defs }) {
  const find = lookup(db, await buildScope(db, batchId, null, cohort), dx);
  const out = [];
  for (const step of plan.steps) {
    const def = defs.find(d => d.id === step.template_id), m = step.parameters.measure;
    if (!def || !Object.hasOwn(def.params || {}, 'unit') || !m || typeof m.code !== 'string' || (plan.kind === 'pathway' && step.parameters.unit)) { out.push(step); continue; }
    const found = await find({ domain: 'observation', system: m.system || null, code: m.code });
    const wanted = step.parameters.unit, unit = found.units.includes(wanted) ? wanted : found.units[0] || wanted;
    out.push(unit ? { ...step, parameters: { ...step.parameters, unit } } : step);
  }
  return out;
}

function register(app, getPool, appPool, opts = {}) {
  const deps = {
    cohort: () => cohorts.active(), ranges: () => loadRanges(appPool),
    list: (batchId, q, cohort) => readOnly(getPool, async db => {
      const c = await options.concepts(db, batchId, 'diagnosis-concepts', { q, limit: LIST_LIMIT }, cohort);
      return { items: [...c.items, ...(await listFindings(db, batchId, q, cohort))], truncated: c.truncated };
    }),
    find: (batchId, dx, cohort) => readOnly(getPool, db => findDiagnosis(db, batchId, dx, cohort)),
    check: args => readOnly(getPool, db => addStatus(db, args)),
    units: args => readOnly(getPool, db => fillUnits(db, args)),
    run: (spec, drilldown, cohort, ranges) => T.run(getPool, { spec, drilldown }, cohort, ranges),
    ...opts.deps
  };
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await work(req)) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message.slice(0, 120) : (e.code || 'error'));   // never the key or the data
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });

  route('get', '/api/context/diagnoses', 'Listing diagnoses', async req => {
    const r = await deps.list(String(req.query.batchId || ''), req.query.q, await deps.cohort());
    return { diagnoses: r.items, truncated: r.truncated };
  });

  // The model can take minutes, longer than a hosting proxy holds a request open (it then answers 502). So the request
  // only starts a job, and the page asks for the result. Jobs are in memory: a restart loses them.
  const jobs = new Map();
  route('get', '/api/ai/context/suggest/:id', 'Context suggestions', async req => {
    const job = jobs.get(req.params.id);
    if (!job) throw bad('That request is no longer held (the server may have restarted): ask again.', 404);
    if (job.error) throw bad(job.error, job.status);
    return job.result ? { done: true, ...job.result } : { done: false };
  });

  route('post', '/api/ai/context/suggest', 'Context suggestions', async req => {
    const body = req.body || {}, picked = C.cleanDiagnosis(body);
    const cfg = llm.getConfig();
    if (!cfg.apiKey || !cfg.model) throw bad('Save an API key and a model in "AI settings" first.');
    const cohort = await deps.cohort();
    const batchId = cohort ? cohort.population_scope : typeof body.batchId === 'string' ? body.batchId : '';
    const dx = await deps.find(batchId, picked, cohort);   // before the model is asked: it must be in the data
    const ranges = await deps.ranges();
    const defs = T.DEFINITIONS;
    const preview = spec => T.preview({ ...spec, scope: { batch_id: batchId || null } }, cohort, ranges);
    const messages = C.buildMessages(dx, C.catalogForModel(defs));
    for (const [id, j] of jobs) if (Date.now() - j.at > JOB_KEEP_MS) jobs.delete(id);
    if (jobs.size >= MAX_JOBS) throw bad('Too many suggestion requests are waiting: try again in a few minutes.', 429);
    const id = crypto.randomUUID(), job = { at: Date.now() };
    jobs.set(id, job);
    const work = async () => {
    let reply = null, last = null;
    for (let i = 0; i < TRIES && !reply; i++) {
      try {
        // json mode is asked for first; some models answer with nothing under it, so later tries go without
        const text = await llm.request(cfg, messages, { fetchImpl: opts.fetch, timeoutMs: opts.timeoutMs || MODEL_MS, temperature: 0.2, json: i === 0, maxTokens: TOKENS });
        reply = C.cleanReply(text, { dx, defs, preview });
      } catch (e) {
        if (!e.status || (e.status !== 502 && e.status !== 400) || HOPELESS.test(e.message)) throw e;
        last = e;
      }
    }
    if (!reply) throw last;
    const out = await deps.check({ batchId, cohort, dx, reply, defs, preview });
    return { ai_generated: true, diagnosis: dx, ...out, droppedCount: out.dropped.length,
      cohort: cohort ? { id: String(cohort.id), name: cohort.name } : null, model: cfg.model, provider: llm.labelOf(cfg) };
    };
    work().then(result => { job.result = result; }, e => {
      console.error('Context suggestions failed:', e.status ? e.message.slice(0, 120) : (e.code || 'error'));
      job.status = e.status || 500; job.error = e.status ? e.message : 'Context suggestions failed';
    });
    return { jobId: id };
  });

  // No model is involved here
  route('post', '/api/context/run', 'Running the suggestion', async req => {
    const body = req.body || {}, suggestion = body.suggestion;
    const picked = C.cleanDiagnosis(suggestion && suggestion.diagnosis);
    const cohort = await deps.cohort();
    const batchId = cohort ? cohort.population_scope : typeof body.batchId === 'string' ? body.batchId : '';
    const dx = await deps.find(batchId, picked, cohort);
    const defs = T.DEFINITIONS;
    const plan = cleanSuggestion(suggestion, dx, defs);
    const steps = await deps.units({ batchId, cohort, dx, plan, defs });
    const ranges = await deps.ranges();
    const runs = [];
    for (const step of steps) {
      try {
        const spec = C.specFor(dx, step, defs.find(d => d.id === step.template_id), { batch_id: batchId || null });
        runs.push({ template_id: step.template_id, ...(await deps.run(spec, body.drilldown === true, cohort, ranges)) });
      } catch (e) {
        if (!e.status) throw e;
        runs.push({ template_id: step.template_id, error: e.message });
      }
    }
    return { diagnosis: dx, kind: plan.kind, name: plan.name, runs, cohort: cohort ? { id: String(cohort.id), name: cohort.name } : null };
  });
}

async function selftest() {
  const assert = require('assert');
  const c = { domain: 'observation', system: C.SYS.loinc, code: '4548-4', display: 'HbA1c' };
  const full = { patients: 3, together: 2, records: 4, dated: 4, numbers: 4, units: ['%'] };
  const run = (found, wanted = '%') => { const s = state(); judge(s, c, found); const unit = judgeUnit(s, c, found, wanted); return [s.status, unit]; };
  assert.deepStrictEqual(run(full), ['ready', '%']);
  assert.deepStrictEqual(run({ ...full, patients: 0, together: 0 }), ['unavailable', '%']);
  assert.deepStrictEqual(run({ ...full, together: 0 }), ['unavailable', '%']);
  assert.deepStrictEqual(run({ ...full, dated: 1 }), ['partial', '%']);
  assert.deepStrictEqual(run(full, 'mg/dL'), ['partial', '%']);
  assert.deepStrictEqual(run(full, null), ['ready', '%']);
  assert.deepStrictEqual(run({ ...full, units: [] }), ['unavailable', '%']);
  const s = state(); judge(s, { ...c, domain: 'diagnosis' }, { ...full, together: 0 });
  assert.strictEqual(s.status, 'partial');

  const routes = {}, app = { get: (p, f) => { routes[p] = f; }, post: (p, f) => { routes[p] = f; } };
  const sent = [], replies = [];
  const fetchImpl = async (url, o) => { sent.push(o.body); return { ok: true, json: async () => ({ choices: [{ message: { content: replies.shift() } }] }) }; };
  register(app, () => null, null, { fetch: fetchImpl, deps: {
    cohort: async () => null, ranges: async () => undefined,
    list: async () => ({ items: [{ code: '1' }], truncated: false }),
    find: async (b, dx) => { if (dx.code === 'none') throw bad('No patient', 404); return { ...dx, display: 'Name from data', patients: 7 }; },
    check: async ({ reply }) => reply
  } });
  const send = async (path, req) => { const o = { status: 200 }; await routes[path](req, { set() {}, json: j => { o.body = j; }, status(n) { o.status = n; return this; } }); return o; };
  const suggest = async body => {
    const start = await send('/api/ai/context/suggest', { body });
    if (!start.body.jobId) return start;
    for (;;) {
      const r = await send('/api/ai/context/suggest/:id', { params: { id: start.body.jobId } });
      if (r.status !== 200 || r.body.done) return r;
      await new Promise(ok => setImmediate(ok));
    }
  };
  assert.deepStrictEqual((await send('/api/context/diagnoses', { query: {} })).body.diagnoses, [{ code: '1' }]);
  llm.getConfig = () => ({ provider: 'openrouter', apiKey: '', model: '' });
  assert.strictEqual((await suggest({ code: '44054006' })).status, 400);
  llm.getConfig = () => ({ provider: 'openrouter', apiKey: 'sk-test-key-123', model: 'a/model' });
  assert.strictEqual((await suggest({})).status, 400);
  assert.strictEqual((await suggest({ code: 'none' })).status, 404);
  assert.strictEqual(sent.length, 0, 'the model is not asked about a diagnosis the data does not have');
  replies.push('not json', '{"elements":[{"resource":"Observation","system":"LOINC","code":"4548-4"}],"pathways":[]}');
  const ok = await suggest({ system: C.SYS.snomed, code: '44054006', display: 'INJECTED TEXT' });
  assert.ok(ok.status === 200 && ok.body.elements.length === 1 && ok.body.droppedCount === 0 && sent.length === 2, JSON.stringify(ok.body));
  assert.ok(sent[0].includes('Name from data') && !sent[0].includes('INJECTED') && !JSON.stringify(ok.body).includes('sk-test'));
  replies.push('x', 'x', 'x');
  assert.strictEqual((await suggest({ code: '44054006' })).status, 502);
  // running: the suggestion is checked again, and one failing step does not stop the others
  const ran = [];
  register(app, () => null, null, { deps: {
    cohort: async () => null, ranges: async () => undefined, find: async (b, dx) => ({ ...dx, display: 'D', patients: 1 }),
    units: async ({ plan }) => plan.steps,
    run: async spec => { ran.push(spec); if (spec.template_id === 'test-trend') throw bad('no unit'); return { rows: [] }; }
  } });
  const go = suggestion => send('/api/context/run', { body: { suggestion } });
  const diagnosis = { system: C.SYS.snomed, code: '44054006' };
  const el = await go({ diagnosis, element: { resource: 'Observation', system: 'LOINC', code: '4548-4', unit: '%' } });
  assert.deepStrictEqual(el.body.runs.map(r => [r.template_id, r.error]), [['test-value-distribution', undefined], ['test-trend', 'no unit'], ['abnormal-results', undefined]]);
  const pw = await go({ diagnosis, pathway: { name: 'P', steps: [{ template_id: 'diagnosis-frequency', parameters: { top: 5, gender: ['f'], sql: 'DROP' } }] } });
  assert.deepStrictEqual([pw.status, ran.at(-1).parameters, ran.at(-1).population.cohort_type], [200, { top: 5 }, 'diagnosis']);
  for (const x of [undefined, { diagnosis }, { diagnosis, element: {}, pathway: {} }, { diagnosis, element: { resource: 'Observation', system: 'LOINC', code: '1' } },
    { diagnosis, pathway: { steps: [] } }, { diagnosis, pathway: { steps: [{ template_id: 'drop-tables' }] } }]) assert.strictEqual((await go(x)).status, 400, JSON.stringify(x));
  console.log('routes-context.js self-test: all checks passed');
}

module.exports = { register, findDiagnosis, addStatus, cleanSuggestion, fillUnits, judge, judgeUnit, selftest };
if (require.main === module && process.argv.includes('--selftest')) selftest();
