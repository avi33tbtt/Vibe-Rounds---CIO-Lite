'use strict';
// Research orchestrator: one step per request (PLAN.md "Research orchestrator"). The browser drives the loop and keeps the
// history, so the person can stop, add input and ask for more steps. The server keeps nothing.
//
//   POST /api/ai/research/step  { step, of, batchId?, cohortId?, history?: [{ key, title, insights: [text] }], inputs?: [text] }
//     -> { success, ai_generated: true, step, action: { kind, key, title, why }, result (as a run, with drilldown),
//          insights: [{ scope: 'cohort' | 'patients', text, rows: [0-based row] }], note?, cohort: { id, name } | null, model, provider }
//
// Self-test: node routes-research.js --selftest
const assert = require('assert');
const llm = require('./llm');
const cohorts = require('./cohort-store');
const R = require('./research');
const T = require('./routes-templates');
const options = require('./tpl-options');
const { runQuery } = require('./routes-custom');
const { buildScope } = require('./custom-views');
const { verifyReadOnly } = require('./readonly');
const { catalogForModel } = require('./routes-next-steps');
const G = require('./research-guide');
const { load: loadRanges } = require('./routes-ranges');

const PLAN_TRIES = 3, READ_TRIES = 3;
const TOKENS = 4000;   // reasoning models spend part of this before they answer: too little gives an empty reply
// Errors that trying again cannot fix
const HOPELESS = /Unauthorized|Forbidden|Payment required|Model not found|Rate limited/;
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

async function readOnly(getPool, work) {
  const client = await (await verifyReadOnly(getPool())).connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query('SET LOCAL statement_timeout = 60000');
    return await work(client);
  } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
}

// What the population holds, in names, codes and counts. ids stay on the server: they are only used to filter results.
async function explore(db, batchId, cohort) {
  const scope = await buildScope(db, batchId, null, cohort);
  const ids = new Set((await db.query(`${scope.with} SELECT patient_id::text AS id FROM p`)).rows.map(r => r.id));
  if (!ids.size) throw bad('This cohort has no patients: choose or create another one.', 409);
  const get = (type, limit) => options.list(db, batchId, type, { limit }, cohort).then(r => r.items);
  const known = {
    genders: await get('gender-values', 10),
    diagnoses: await get('diagnosis-concepts', 25), tests: await get('observation-concepts', 25),
    medications: await get('medication-concepts', 20), procedures: await get('procedure-concepts', 10),
    encounterTypes: await get('encounter-types', 10)
  };
  const units = (await db.query(`${scope.with} SELECT btrim(code) AS code, array_agg(DISTINCT btrim(unit)) AS units FROM ob WHERE code IS NOT NULL AND btrim(unit) <> '' GROUP BY 1`)).rows;
  const unitsOf = new Map(units.map(u => [u.code, u.units.slice(0, 4)]));
  known.tests = known.tests.map(t => ({ ...t, units: unitsOf.get(t.code) || [] }));
  const context = { cohort: cohort ? String(cohort.name).slice(0, 80) : 'all patients of the population', patients: ids.size, asOf: scope.asOf };
  return { ids, known, context };
}

// Every code, system and value the model may copy into a template's parameters
function knownValues(known) {
  const seen = new Set();
  Object.values(known).forEach(list => list.forEach(x => [x.code, x.system, x.value, ...(x.units || [])].forEach(v => { if (v !== null && v !== undefined) seen.add(String(v)); })));
  return seen;
}

function register(app, getPool, appPool, opts = {}) {
  const deps = {
    cohort: () => cohorts.active(), ranges: () => loadRanges(appPool),
    explore: (batchId, cohort) => readOnly(getPool, db => explore(db, batchId, cohort)),
    catalog: (batchId, cohort) => T.catalog(getPool, batchId, cohort),
    runTemplate: (spec, cohort, ranges) => T.run(getPool, { spec, drilldown: true }, cohort, ranges),
    runSql: (action, batchId, cohort) => runQuery(getPool, { sql: action.sql, mode: R.SQL_MODE, batchId, title: action.title, drilldown: true, cohort }),
    ...opts.deps
  };

  app.post('/api/ai/research/step', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const q = R.cleanRequest(req.body);
      const cfg = llm.getConfig();
      if (!cfg.apiKey || !cfg.model) throw bad('Save an API key and a model in "AI settings" first.');
      const cohort = await deps.cohort(), cohortId = cohort ? String(cohort.id) : null;
      if (q.cohortId !== undefined && q.cohortId !== cohortId) throw bad('The active cohort changed since this research began: press New research.', 409);
      const batchId = cohort ? cohort.population_scope : q.batchId;
      const ranges = await deps.ranges();
      const { ids, known, context } = await deps.explore(batchId, cohort);
      const catalog = catalogForModel(await deps.catalog(batchId, cohort), T.DEFINITIONS);
      // json mode is asked for first; some models answer with nothing under it, so later tries go without
      const ask = (messages, json) => llm.request(cfg, messages, { fetchImpl: opts.fetch, timeoutMs: opts.timeoutMs || 90000, temperature: 0.2, json, maxTokens: TOKENS });
      // context suggestions sent by the page: cleaned, limited to templates in this catalog; their codes may be copied like the known values
      const guide = G.cleanGuidance(q.guidance, new Set(catalog.map(c => c.id)));
      const ctx = { catalog, seen: new Set([...knownValues(known), ...guide.seen]), done: new Set(q.history.map(h => h.key)), definitions: T.DEFINITIONS,
        preview: spec => T.preview({ ...spec, scope: { batch_id: batchId || null } }, cohort, ranges) };

      // plan and run: a choice that is refused, or cannot run, goes back to the model with the reason
      let action = null, result = null, repair = null;
      for (let i = 0; i < PLAN_TRIES && !result; i++) {
        let reply = '';
        try {
          reply = await ask(R.planMessages({ context, known, catalog, history: q.history, inputs: q.inputs, step: q.step, of: q.of, guidance: guide.suggestions }, repair && repair.reply ? repair : null), i === 0);
          action = R.parsePlan(reply, ctx);
          result = action.kind === 'template' ? await deps.runTemplate(action.spec, cohort, ranges) : await deps.runSql(action, batchId, cohort);
        } catch (e) {
          if (!e.status || (e.status !== 502 && e.status !== 400) || HOPELESS.test(e.message)) throw e;   // not the model's fault
          repair = { reply: String(reply), error: e.message };
        }
      }
      if (!result) throw bad('The model could not choose a runnable analysis (' + repair.error.slice(0, 200) + '). Try again or choose another model.', 422);

      // read: a failure here keeps the result, with a note
      let found = [], note = null, readFailed = false;
      const table = R.tableForModel(result, ids, action.title, result.english);
      if (!table) note = 'This result was not sent to the model: every column could identify a patient.';
      else {
        const messages = R.readMessages({ context, action, table, history: q.history, inputs: q.inputs });
        let why = '';
        for (let i = 0; i < READ_TRIES && !found.length; i++) {
          try {
            found = R.parseReading(await ask(messages, i === 0), table.rows.length);
            why = found.length ? '' : 'it wrote no insight';
          } catch (e) {
            if (!e.status) throw e;
            why = e.message;
            if (HOPELESS.test(why)) break;
          }
        }
        if (!found.length) { readFailed = true; note = 'The result could not be read by the model: ' + why; }
      }
      res.json({ success: true, ai_generated: true, step: q.step, action: { kind: action.kind, key: action.key, title: action.title, why: action.why }, result, insights: found, ...(note ? { note } : {}), ...(readFailed ? { readFailed } : {}),
        cohort: cohort ? { id: cohortId, name: cohort.name } : null, asOf: context.asOf, patients: context.patients, model: cfg.model, provider: llm.labelOf(cfg) });
    } catch (e) {
      console.error('Research step failed:', e.status ? e.message.slice(0, 120) : (e.code || 'error'));   // never the key or the data
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'The research step failed' });
    }
  });
}

function selftest() {
  assert.deepStrictEqual([...knownValues({ a: [{ code: '1', system: null, units: ['mg'] }, { value: 'f' }] })], ['1', 'mg', 'f']);
  const routes = {}, app = { post: (path, fn) => { routes[path] = fn; } };
  const sent = [], replies = [];
  const fetchImpl = async (url, o) => { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ choices: [{ message: { content: replies.shift() } }] }) }; };
  const result = { title: 'T', columns: ['pid', 'gender', 'patients'], rows: [{ pid: 'pat-0001', gender: 'f', patients: 2 }], scope: { patients: 2, batches: ['a'] }, drilldown: { available: true, rows: [{ ids: ['pat-0001'] }] } };
  let fail = true;
  const catalogCards = [];
  register(app, () => null, null, { fetch: fetchImpl, deps: {
    cohort: async () => ({ id: 3, name: 'Adults', population_scope: 'batch:a' }), ranges: async () => undefined,
    explore: async () => ({ ids: new Set(['pat-0001']), known: { genders: [{ value: 'f', patients: 2 }] }, context: { patients: 2 } }),
    catalog: async () => catalogCards, runTemplate: async () => result,
    runSql: async () => { if (fail) { fail = false; throw Object.assign(new Error('The query could not run: boom'), { status: 400 }); } return result; }
  } });
  const send = async body => { const o = {}; await routes['/api/ai/research/step']({ body }, { set() {}, json: j => { o.body = j; o.status = o.status || 200; }, status(s) { o.status = s; return this; } }); return o; };
  return (async () => {
    llm.getConfig = () => ({ provider: 'openrouter', apiKey: 'sk-test-key-123', model: 'a/model' });
    assert.strictEqual((await send({ step: 2, of: 1 })).status, 400);
    assert.strictEqual((await send({ step: 1, of: 1, cohortId: '9' })).status, 409);
    const plan = JSON.stringify({ action: 'sql', title: 'By gender', why: 'start', sql: 'SELECT gender, count(DISTINCT patient_id)::int AS patients FROM p GROUP BY 1' });
    // a refused choice, then one that fails to run, then a good one; then the reading
    replies.push('{"action":"sql","sql":"SELECT patient_id FROM p"}', plan, plan, JSON.stringify({ insights: [{ scope: 'patients', text: 'Two women.', rows: [1] }] }));
    const o = await send({ step: 1, of: 2, cohortId: '3', inputs: ['look at women'] });
    assert.strictEqual(o.status, 200, JSON.stringify(o.body));
    assert.deepStrictEqual(o.body.insights, [{ scope: 'patients', text: 'Two women.', rows: [0] }]);
    assert.ok(sent.length === 4 && !JSON.stringify(sent).includes('pat-0001') && !JSON.stringify(o.body).includes('sk-test') && JSON.stringify(sent[0]).includes('look at women'));
    assert.strictEqual(o.body.result.drilldown.rows[0].ids[0], 'pat-0001');   // the browser still gets the case ids
    // context suggestions as guidance: kept only for templates in the catalog, and their codes may be copied (the page sent them)
    sent.length = 0;
    const guidance = { sets: [{ diagnosis: { system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' }, elements: [{ resource: 'Observation', system: 'LOINC', code: '4548-4', display: 'HbA1c', unit: '%', status: 'ready', why: 'control' }] }] };
    replies.push(plan, JSON.stringify({ insights: [{ scope: 'cohort', text: 'Nothing unusual here.', rows: [] }] }));
    await send({ step: 1, of: 1, guidance });
    assert.ok(!/Suggested analyses/.test(JSON.stringify(sent[0])), 'no template in the catalog: nothing to suggest');
    sent.length = 0; catalogCards.push({ id: 'test-value-distribution', title: 'Distribution of a test result', category: 'Tests', description: 'd', status: 'ready' });
    replies.push(plan, JSON.stringify({ insights: [{ scope: 'cohort', text: 'Nothing unusual here.', rows: [] }] }));
    await send({ step: 1, of: 1, guidance });
    assert.ok(/Suggested analyses \(data\)/.test(sent[0].messages[1].content) && sent[0].messages[1].content.includes('4548-4') && /Use them as your main guide/.test(sent[0].messages[0].content));
    catalogCards.length = 0;
    replies.push('x', 'x', 'x');
    assert.strictEqual((await send({ step: 1, of: 1 })).status, 422);
    replies.push(plan, null, 'junk', '- A finding long enough to keep.');
    const again = await send({ step: 1, of: 1 });
    assert.ok(again.body.insights.length === 1 && !again.body.readFailed);
    replies.push(plan, 'not json', 'not json', 'not json');
    const n = await send({ step: 1, of: 1 });
    assert.ok(n.status === 200 && n.body.readFailed && !n.body.insights.length && /could not be read/.test(n.body.note));
    console.log('routes-research.js self-test: all checks passed');
  })();
}

module.exports = { register, explore, knownValues, selftest };
if (require.main === module && process.argv.includes('--selftest')) selftest();
