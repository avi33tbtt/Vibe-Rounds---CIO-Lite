'use strict';
// Analytics templates: the catalog and the preview. The browser sends a specification, never SQL; the English question and
// the SQL are both made from it here. Preview runs nothing.
//
//   GET  /api/templates?batchId= -> { templates: [{ id, version, title, category, description, needs, question, limitations, status, reasons }] }
//        status: ready | partial | unavailable for the chosen population (tpl-options.js)
//   GET  /api/templates/options?type=&batchId=&q=&limit= -> { type, items: [{ system, code, display, patients }], truncated, limit, search }
//        type: diagnosis-concepts, observation-concepts, medication-concepts, procedure-concepts, immunization-concepts (as above);
//        gender-values, encounter-types, observation-units, allergy-severities, payer-types -> items: [{ value, patients }];
//        available-grouping-fields -> items: [{ id, label, available, reasons }];
//        available-date-range -> { asOf, from, to, domains: [{ domain, label, dated, records, from, to }] }.
//        code (+ system) limits observation-units to the units of one test; q is a search in the code and the name (concepts only); limit 1-200 (default 50 concepts, 100 values). The active cohort limits the counts.
//   GET  /api/templates/capabilities?batchId= -> { capabilities: { population, batches, domains } }
//   GET  /api/templates/:id      -> { template: { ..., unit, grain, population, params } }
//   POST /api/templates/preview  { spec } -> { english, sql, values, mode, drilldown, spec, spec_hash, warnings, errors }
//        A specification that does not check out answers with errors: [{ path, message }] and no SQL.
//   POST /api/templates/run      { spec, drilldown?, enrich? } -> the result of a plain-English run, plus english, spec,
//        values, spec_hash and warnings. enrich (V3 / V5): 'all' or a list of domains. The SQL is compiled here again.
//
// The population is the picker's (spec.scope.batch_id). An active cohort wins over it, and the server writes it into the
// specification whatever the browser sent, so the English question names what a run would use.
//
// Self-test: node routes-templates.js --selftest
const { compile } = require('./tpl-compile');
const { english } = require('./tpl-english');
const cohorts = require('./cohort-store');
const { runQuery } = require('./routes-custom');
const { normalizeEnrich } = require('./enrich-keys');
const { verifyReadOnly } = require('./readonly');
const options = require('./tpl-options');
const { load: loadRanges } = require('./routes-ranges');

const CATALOG = [...require('./tpl-catalog-people'), ...require('./tpl-catalog-diagnoses'), ...require('./tpl-catalog-tests'), ...require('./tpl-catalog-treatments'), ...require('./tpl-catalog-care'), ...require('./tpl-catalog-claims'), ...require('./tpl-catalog-quality'), ...require('./tpl-catalog-ranges'), ...require('./tpl-catalog-patterns'), ...require('./tpl-catalog-medications'), ...require('./tpl-catalog-multimorbidity'), ...require('./tpl-catalog-utilization'), ...require('./tpl-catalog-quality-care'), ...require('./tpl-catalog-comparison')];// Every template can be run on the patients with one diagnosis (population cohort_type 'diagnosis'), except those that
// already take their own diagnoses: for them a diagnosis population would say the same thing twice.
const OWN_DIAGNOSIS = new Set(['patients-with-diagnosis', 'patients-with-two-diagnoses', 'co-occurring-diagnoses', 'cohort-a-vs-b', 'diagnosis-order', 'compare-test-groups', 'compare-medications-groups', 'compare-encounters-groups']);
const DEFINITIONS = CATALOG.map(d => d.population || OWN_DIAGNOSIS.has(d.id) ? d : { ...d, population: ['all', 'diagnosis'] });

const byId = new Map(DEFINITIONS.map(d => [d.id, d]));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

const summary = d => ({ id: d.id, version: d.version, title: d.title, category: d.category, description: d.description });
// for the library: what the template needs, and its question filled in with example values
const needs = d => (d.requires || ['patient']).map(r => options.DOMAINS[r.domain || r].label + (r.dates ? ' with dates' : ''));
const question = d => { const t = preview({ spec_version: '1.0', template_id: d.id, template_version: d.version, parameters: d.example || {} }, null, undefined, d).english; return t ? t.slice(0, t.indexOf('?') + 1) : ''; };
const card = d => ({ ...summary(d), needs: needs(d), question: question(d), limitations: [...(d.limitations || []), ...(d.notes || []), ...(d.denominator ? [d.denominator] : [])] });
// Only data goes out: never the sql function
const detail = d => ({ ...card(d), unit: d.unit, grain: d.grain, population: d.population || ['all'], params: d.params });

function find(id) {
  const d = byId.get(String(id));
  if (!d) throw bad('Unknown template.', 404);
  return d;
}

function withCohort(spec, cohort) {
  if (!isObject(spec) || (spec.scope !== undefined && spec.scope !== null && !isObject(spec.scope))) return spec;   // validation reports it
  const scope = { ...spec.scope };
  delete scope.cohort;
  if (cohort) { scope.batch_id = cohort.population_scope; scope.cohort = { id: String(cohort.id), name: cohort.name }; }
  return { ...spec, scope };
}

// given: a definition that is not in the analytics catalog (a visualization template with its own query)
function prepare(input, cohort, enrich, ranges, given) {
  if (!isObject(input)) throw bad('Send a specification as { "spec": { ... } }.');
  const def = given || find(input.template_id);
  return { def, r: compile(withCohort(input, cohort), def, { enrich, ranges }) };
}

function preview(input, cohort, ranges, given) {
  const { def, r } = prepare(input, cohort, undefined, ranges, given);
  if (!r.ok) return { english: null, sql: null, values: [], warnings: [], errors: r.errors };
  return { english: english(r.spec, def), sql: r.sql, values: r.values, mode: r.mode, drilldown: r.drilldown, spec: r.spec, spec_hash: r.spec_hash, warnings: r.warnings, errors: [] };
}

const SMALL = 5;
// Small groups are shown, with a warning
const smallGroups = rows => rows.some(r => typeof r.patients === 'number' && r.patients > 0 && r.patients < SMALL)
  ? [`Some counts are under ${SMALL} patients: read them with care.`] : [];

async function run(getPool, body, cohort, ranges, given) {
  const b = body || {}, enrich = normalizeEnrich(b.enrich) || [];
  const { def, r } = prepare(b.spec, cohort, enrich, ranges, given);
  if (!r.ok) throw bad(r.errors.map(e => (e.path ? e.path + ': ' : '') + e.message).join(' '));
  // the same cohort the specification names, even if another is activated meanwhile
  const out = await runQuery(getPool, { sql: r.sql, values: r.values, mode: r.mode, enrich, batchId: r.spec.scope.batch_id, title: r.title,
    drilldown: b.drilldown === true && r.drilldown, cohort });
  if (b.drilldown === true && !r.drilldown) out.drilldown = { available: false, reason: r.drilldownReason };
  return { ...out, english: english(r.spec, def), spec: r.spec, spec_hash: r.spec_hash, values: r.values, limitations: def.limitations || [], warnings: [...r.warnings, ...smallGroups(out.rows)] };
}

// The population the page has chosen; an active cohort wins. A population with no data gives every template the same reason.
async function readOnly(getPool, work) {
  const client = await (await verifyReadOnly(getPool())).connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query('SET LOCAL statement_timeout = 60000');
    return await work(client);
  } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
}

async function catalog(getPool, batchId, cohort) {
  let caps = null, why = null;
  try { caps = await readOnly(getPool, db => options.capabilities(db, batchId, cohort)); }
  catch (e) { if (!e.status) throw e; why = e.message; }
  return DEFINITIONS.map(d => ({ ...card(d), ...(caps ? options.status(d, caps) : { status: 'unavailable', reasons: [why] }) }));
}

function register(app, getPool, appPool) {
  const ranges = () => loadRanges(appPool);
  const route = (method, path, what, work) => app[method](path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await work(req)) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  route('get', '/api/templates', 'Listing templates', async req => ({ templates: await catalog(getPool, String(req.query.batchId || ''), await cohorts.active()) }));
  // before /:id, which would take "capabilities" for a template id
  route('get', '/api/templates/capabilities', 'Reading the data capabilities', async req => ({ capabilities: await readOnly(getPool, async db => options.capabilities(db, String(req.query.batchId || ''), await cohorts.active())) }));
  route('get', '/api/templates/options', 'Reading the option list', req => readOnly(getPool, async db => options.list(db, String(req.query.batchId || ''), req.query.type, { q: req.query.q, limit: req.query.limit, code: req.query.code, system: req.query.system }, await cohorts.active())));
  route('get', '/api/templates/:id', 'Reading a template', req => ({ template: detail(find(req.params.id)) }));
  route('post', '/api/templates/preview', 'Template preview', async req => preview(req.body && req.body.spec, await cohorts.active(), await ranges()));
  route('post', '/api/templates/run', 'Running the template', async req => run(getPool, req.body, await cohorts.active(), await ranges()));
}

module.exports = { register, run, preview, catalog, readOnly, card, DEFINITIONS };

module.exports.selftest = () => {
  const assert = require('assert');
  assert.strictEqual(byId.size, DEFINITIONS.length);
  for (const d of DEFINITIONS) {
    // every choice must show in the English question
    for (const k of Object.keys(d.params)) assert.ok(d.english.includes(/^age_/.test(k) ? '{age}' : `{${k}}`), d.id + ' ' + k);
    assert.ok(!('sql' in detail(d)) && !('example' in detail(d)) && !('check' in detail(d)));
    const plain = preview({ spec_version: '1.0', template_id: d.id, template_version: d.version, parameters: d.example || {} });
    assert.ok(plain.errors.length === 0 && plain.english && plain.sql && plain.drilldown, d.id + ' ' + JSON.stringify(plain.errors));
  }
  const spec = { spec_version: '1.0', template_id: 'patient-count', template_version: 1, parameters: { gender: ['female'], age_min: 30, age_max: 70 }, scope: { batch_id: 'batch:a', cohort: { id: '9', name: 'Forged' } } };
  const p = preview(spec, null);
  assert.strictEqual(p.english, 'How many patients are there, recorded as female, aged 30–70? Counted in patients. Population: a.');
  assert.deepStrictEqual(p.values, [['female'], 30, 70]);
  assert.ok(preview(spec, { id: 2, name: 'Adults', population_scope: 'group:g' }).english.endsWith('Cohort: Adults.'));
  assert.strictEqual(preview({ ...spec, parameters: { sql: 'x' } }).sql, null);
  assert.strictEqual(preview({ ...spec, scope: 'x' }).errors[0].path, 'scope');
  assert.throws(() => preview({ template_id: '__proto__' }), e => e.status === 404);
  assert.throws(() => preview(undefined), e => e.status === 400);
  // age bands: the width is a bound value, the default is 10, the bands read the age column, drill-down is on
  const ab = (id, parameters) => preview({ spec_version: '1.0', template_id: id, template_version: 1, parameters });
  const d10 = ab('age-distribution', {});
  assert.deepStrictEqual(d10.values, [10]);
  assert.ok(d10.sql.includes('age / $1::int * $1::int') && !/\b10\b/.test(d10.sql.replace(/\$1/g, '')) && d10.drilldown && d10.mode === 'v2');
  assert.strictEqual(d10.english, 'What is the age distribution of patients, in 10-year age bands? Counted in patients. Percentages are of all the patients counted, including those with no birth date. Population: all batches.');
  const g5 = ab('age-band-by-gender', { band_size: '5', gender: ['female'], age_min: 20 });
  assert.deepStrictEqual(g5.values, [['female'], 20, 5]);
  assert.ok(g5.sql.includes('GROUP BY 1, 2') && g5.sql.includes('::text || \'–\'') && g5.drilldown);
  assert.ok(/in 5-year age bands/.test(g5.english) && /recorded as female/.test(g5.english) && /aged 20 or over/.test(g5.english));
  assert.strictEqual(ab('age-distribution', { band_size: '7' }).errors[0].path, 'parameters.band_size');
  assert.strictEqual(ab('age-distribution', { band_size: "10'; DROP TABLE p;--" }).sql, null);
  // population by diagnosis: allowed for every template except the four that take their own diagnoses; the diagnosis is bound
  // (code, system) before the filters, the question says who the patients are, and the others refuse it
  const dxPop = id => preview({ spec_version: '1.0', template_id: id, template_version: 1, population: { cohort_type: 'diagnosis', concept: { domain: 'diagnosis', system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' } }, parameters: (byId.get(id).example || {}) });
  for (const d of DEFINITIONS) {
    const x = dxPop(d.id);
    if (OWN_DIAGNOSIS.has(d.id)) { assert.strictEqual(x.errors[0].path, 'population.cohort_type', d.id); continue; }
    assert.ok(x.errors.length === 0 && /FROM dx WHERE btrim\(code\) = \$1::text/.test(x.sql) && x.values[0] === '44054006' && x.values[1] === 'http://snomed.info/sct' && /with Diabetes/.test(x.english), d.id + ' ' + JSON.stringify(x.errors));
  }
  assert.ok(/How many patients with Diabetes are there\?/.test(dxPop('patient-count').english));
  // diagnoses: concepts are bound as code + system, never as text in the SQL; one diagnosis twice is refused
  const dm = (code, system) => ({ domain: 'diagnosis', system, code, display: 'Name' });
  const one = preview({ spec_version: '1.0', template_id: 'patients-with-diagnosis', template_version: 1, parameters: { diagnosis: dm("44054006'; DROP TABLE dx;--", null) } });
  assert.deepStrictEqual(one.values, ["44054006'; DROP TABLE dx;--", null]);
  assert.ok(!one.sql.includes('DROP') && /IS NOT DISTINCT FROM \$2::text/.test(one.sql) && one.drilldown);
  assert.ok(/have a recorded diagnosis of Name\? Counted/.test(one.english));
  const two = (a, b) => preview({ spec_version: '1.0', template_id: 'patients-with-two-diagnoses', template_version: 1, parameters: { diagnosis_a: a, diagnosis_b: b } });
  assert.strictEqual(two(dm('1', 's'), dm('1', 's')).errors[0].path, 'parameters.diagnosis_b');
  assert.ok(two(dm('1', 's'), dm('1', 't')).errors.length === 0 && two(dm('1', 's'), dm('2', 's')).values.length === 4);
  assert.strictEqual(preview({ spec_version: '1.0', template_id: 'patients-with-diagnosis', template_version: 1 }).errors[0].path, 'parameters.diagnosis');
  assert.deepStrictEqual(preview({ spec_version: '1.0', template_id: 'diagnosis-frequency', template_version: 1 }).values, [20]);
  // dated templates: V4, the period is bound, undated results are left out
  const per = ab('tests-per-patient', {});
  assert.deepStrictEqual([per.mode, per.values], ['v4', ['12 month']]);
  assert.ok(/results of any test .* during the last 12 months\?/.test(per.english) && per.drilldown, per.english);
  const tr = ab('test-trend', { measure: { domain: 'observation', system: null, code: '1' }, unit: '%', interval: 'quarter', period: { kind: 'absolute', from: '2025-01-01', to: '2025-12-31' } });
  assert.deepStrictEqual(tr.values, ['1', null, '%', '2025-01-01', '2025-12-31', 'YYYY-"Q"Q']);
  assert.ok(tr.mode === 'v4' && tr.drilldown && /for each quarter .*between 1 Jan 2025 and 31 Dec 2025/.test(tr.english), tr.english);
  // the library: every template says what it needs, asks an example question and states its limitations
  for (const d of DEFINITIONS) { const c = card(d); assert.ok(c.needs.length && c.question.endsWith('?') && c.limitations.length && !('sql' in c), d.id); }
  console.log('routes-templates.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
