'use strict';
// Patient data explorer routes (E01a): browse the patients of the chosen population and open one record.
// Taken from VibeRounds-Clinical-Analytics-App (evidence.js patientExplorer, commit 433ff95). The Case app link and the
// cohort filter are left out; the active cohort applies. The scope is the same one the plain-English runs use (custom-views.js buildScope).
//
//   GET /api/explorer/patients?[population=][&q=][&concept=][&gender=][&ageMin=][&ageMax=][&sort=id|age_desc|age_asc][&limit=25][&offset=0]
//        population  '' (everything), 'group:<base>' or 'batch:<suffix>' (a bare suffix is a batch). batchId is accepted as an alias
//        q           patient id or name (substring, case-insensitive)
//        concept     a condition / medication / lab / procedure by display text or code (substring)
//        -> { scope, total, limit, offset, patients: [{ id, name, gender, birthDate, age, conditions, medications, labs, procedures, encounters }] }
//
//   GET /api/explorer/patient?id=<patient_id>[&population=]
//        -> { scope, patient, counts, conditions, medications, labs, procedures, encounters, allergies, immunizations, truncated }
//
// Read-only: SELECTs in a read-only transaction on the verified read-only connection. Nothing is written.
// Self-test:  node routes-explorer.js --selftest

const T = require('./terminology');
const { verifyReadOnly } = require('./readonly');
const { buildScope } = require('./custom-views');

const MAX_ROWS = 1000;   // per record type in the patient view (flagged as truncated when reached)

// ---- pure helpers -------------------------------------------------------------------------------------------
const LAB_BY_CODE = {};
for (const d of Object.values(T.LABS)) LAB_BY_CODE[d.code] = d;

const stripHtml = s => (s === null || s === undefined ? '' : String(s)).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const likeEsc = s => String(s).replace(/[\\%_]/g, c => '\\' + c);
const num = v => { if (v === null || v === undefined || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };

// 'high' | 'low' | 'abnormal' | 'normal' | null (unknown). Order: the flag the source sent, then its reference range,
// then the abnormal limit in terminology.js (only when the unit is the one the limit is defined for).
function labFlag(o, dict = LAB_BY_CODE) {
  const v = num(o.value);
  if (v === null) return null;
  const i = String(o.interp || '').toUpperCase();
  if (['H', 'HH', 'HU', '>'].includes(i)) return 'high';
  if (['L', 'LL', 'LU', '<'].includes(i)) return 'low';
  if (['A', 'AA'].includes(i)) return 'abnormal';
  if (['N'].includes(i)) return 'normal';
  const hi = num(o.hi), lo = num(o.lo);
  if (hi !== null && v > hi) return 'high';
  if (lo !== null && v < lo) return 'low';
  if (hi !== null || lo !== null) return 'normal';
  const d = dict[o.code];
  if (d && (d.dir === 'high' || d.dir === 'low') && (!o.unit || !d.unit || o.unit === d.unit)) {
    if (d.dir === 'high') return v > d.thr ? 'high' : 'normal';
    return v < d.thr ? 'low' : 'normal';
  }
  return null;
}

// ORDER BY for the page (rows aliased p) and for the final select (rows aliased pg)
const SORTS = { id: ['p.patient_id', 'pg.id'], age_desc: ['p.age DESC NULLS LAST, p.patient_id', 'pg.age DESC NULLS LAST, pg.id'], age_asc: ['p.age ASC NULLS LAST, p.patient_id', 'pg.age ASC NULLS LAST, pg.id'] };

// shared SQL snippets (aliases used inside the scope CTE: dx, ob, rx, pr, en, al, im, p)
const DISP = {
  dx: `coalesce(dx.j->'code'->'coding'->0->>'display', dx.j->'code'->>'text')`,
  ob: `coalesce(ob.j->'code'->'coding'->0->>'display', ob.j->'code'->>'text')`,
  rx: `coalesce(rx.j->'medicationCodeableConcept'->'coding'->0->>'display', rx.j->'medicationCodeableConcept'->>'text')`,
  pr: `coalesce(pr.j->'code'->'coding'->0->>'display', pr.j->'code'->>'text')`
};
const NAME = `coalesce(nullif(concat_ws(' ', p.pj->'name'->0->'given'->>0, p.pj->'name'->0->>'family'), ''), p.pj->'name'->0->>'text')`;
const D = col => `to_char(${col}, 'YYYY-MM-DD')`;

function listSql(ctx, f) {
  const P = [], add = v => { P.push(v); return `$${P.length}`; };
  const w = [];
  if (f.gender) w.push(`lower(p.gender) = ${add(f.gender)}`);
  if (f.ageMin !== null) w.push(`date_part('year', age(ref.d, p.birth_date)) >= ${add(f.ageMin)}`);
  if (f.ageMax !== null) w.push(`date_part('year', age(ref.d, p.birth_date)) <= ${add(f.ageMax)}`);
  if (f.q) { const i = add('%' + likeEsc(f.q) + '%'); w.push(`(p.patient_id ILIKE ${i} OR coalesce(${NAME}, '') ILIKE ${i})`); }
  if (f.concept) {
    const i = add('%' + likeEsc(f.concept) + '%');
    w.push(`(EXISTS (SELECT 1 FROM dx WHERE dx.patient_id = p.patient_id AND (dx.code ILIKE ${i} OR ${DISP.dx} ILIKE ${i}))
      OR EXISTS (SELECT 1 FROM rx WHERE rx.patient_id = p.patient_id AND (rx.code ILIKE ${i} OR ${DISP.rx} ILIKE ${i}))
      OR EXISTS (SELECT 1 FROM ob WHERE ob.patient_id = p.patient_id AND (ob.code ILIKE ${i} OR ${DISP.ob} ILIKE ${i}))
      OR EXISTS (SELECT 1 FROM pr WHERE pr.patient_id = p.patient_id AND (pr.code ILIKE ${i} OR ${DISP.pr} ILIKE ${i})))`);
  }
  const sel = `sel AS (SELECT p.patient_id, p.gender, p.birth_date, p.pj, date_part('year', age(ref.d, p.birth_date))::int AS age
      FROM p, ref ${w.length ? 'WHERE ' + w.join(' AND ') : ''})`;
  const countSql = `${ctx.with}, ${sel} SELECT count(*)::int AS n FROM sel`;
  const [orderP, orderPg] = SORTS[f.sort] || SORTS.id;
  const pageSql = `${ctx.with}, ${sel},
    pg AS (SELECT p.patient_id AS id, p.gender, p.birth_date, p.age, p.pj FROM sel p ORDER BY ${orderP} LIMIT ${add(f.limit)} OFFSET ${add(f.offset)})
    SELECT pg.id, ${NAME.replace(/p\.pj/g, 'pg.pj')} AS name, pg.gender, ${D('pg.birth_date')} AS birth_date, pg.age,
      (SELECT count(DISTINCT dx.code)::int FROM dx WHERE dx.patient_id = pg.id) AS conditions,
      (SELECT count(DISTINCT rx.code)::int FROM rx WHERE rx.patient_id = pg.id) AS medications,
      (SELECT count(*)::int FROM ob WHERE ob.patient_id = pg.id) AS labs,
      (SELECT count(*)::int FROM pr WHERE pr.patient_id = pg.id) AS procedures,
      (SELECT count(*)::int FROM en WHERE en.patient_id = pg.id) AS encounters
    FROM pg ORDER BY ${orderPg}`;
  return { countSql, pageSql, params: P, countParams: P.slice(0, P.length - 2) };
}

// FHIR dates may be partial ("2020", "2020-03"); keep the text up to 10 characters, and only when it starts like a year (free text is never shown as a date).
const fhirDay = expr => `(CASE WHEN ${expr} ~ '^[0-9]{4}' THEN left(${expr}, 10) END)`;
const RESOLVED_DX = fhirDay(`coalesce(nullif(dx.j->>'abatementDateTime', ''), nullif(dx.j->>'abatementDate', ''), nullif(dx.j->'abatementPeriod'->>'end', ''))`);
const ENDED_RX = fhirDay(`coalesce(nullif(rx.j->'dosageInstruction'->0->'timing'->'repeat'->'boundsPeriod'->>'end', ''), nullif(rx.j->'dispenseRequest'->'validityPeriod'->>'end', ''))`);

function detailSql(ctx) {
  const agg = sub => `(SELECT coalesce(json_agg(t), '[]'::json) FROM (${sub} LIMIT ${MAX_ROWS + 1}) t)`;
  const text = col => `left(regexp_replace(regexp_replace(coalesce(${col}, ''), '<[^>]*>', ' ', 'g'), '\\s+', ' ', 'g'), 400)`;
  return `${ctx.with}
    SELECT
      (SELECT row_to_json(t) FROM (SELECT p.patient_id AS id, ${NAME} AS name, p.gender, ${D('p.birth_date')} AS birth_date,
         date_part('year', age(ref.d, p.birth_date))::int AS age, ref.d::text AS as_of, p.pj AS resource FROM p, ref WHERE p.patient_id = $1) t) AS patient,
      ${agg(`SELECT dx.code, dx.code_system AS system, ${DISP.dx} AS display, ${D('dx.onset_date')} AS date, dx.j->'clinicalStatus'->'coding'->0->>'code' AS status, ${RESOLVED_DX} AS resolved_date,
               ${text(`dx.j->'text'->>'div'`)} AS note FROM dx WHERE dx.patient_id = $1 ORDER BY dx.onset_date NULLS LAST, dx.code`)} AS conditions,
      ${agg(`SELECT rx.code, ${DISP.rx} AS display, ${D('rx.prescribed_date')} AS date, rx.j->>'status' AS status, ${ENDED_RX} AS end_date, rx.j->'dosageInstruction'->0->>'text' AS dosage,
               ${text(`rx.j->'text'->>'div'`)} AS note FROM rx WHERE rx.patient_id = $1 ORDER BY rx.prescribed_date NULLS LAST, rx.code`)} AS medications,
      ${agg(`SELECT ob.code, ob.code_system AS system, ${DISP.ob} AS display, ob.value, ob.unit, ${D('ob.effective_date')} AS date,
               ob.j->'interpretation'->0->'coding'->0->>'code' AS interp, ob.j->'referenceRange'->0->'high'->>'value' AS hi, ob.j->'referenceRange'->0->'low'->>'value' AS lo,
               ob.j->'valueString' AS text_value
             FROM ob WHERE ob.patient_id = $1 ORDER BY ob.effective_date NULLS LAST, ob.code`)} AS labs,
      ${agg(`SELECT pr.code, ${DISP.pr} AS display, ${D('pr.performed_date')} AS date, ${text(`pr.j->'text'->>'div'`)} AS note
             FROM pr WHERE pr.patient_id = $1 ORDER BY pr.performed_date NULLS LAST, pr.code`)} AS procedures,
      ${agg(`SELECT en.cls AS class, en.j->'type'->0->>'text' AS type, en.j->'reasonCode'->0->>'text' AS reason, ${D('en.start_date')} AS start, ${D('en.end_date')} AS "end",
               en.j->>'status' AS status FROM en WHERE en.patient_id = $1 ORDER BY en.start_date NULLS LAST`)} AS encounters,
      ${agg(`SELECT al.substance, al.reaction, al.severity FROM al WHERE al.patient_id = $1 ORDER BY al.substance`)} AS allergies,
      ${agg(`SELECT im.code, coalesce(im.j->'vaccineCode'->'coding'->0->>'display', im.j->'vaccineCode'->>'text') AS display, ${D('im.occurrence_date')} AS date
             FROM im WHERE im.patient_id = $1 ORDER BY im.occurrence_date NULLS LAST`)} AS immunizations`;
}

// trims the +1 probe row, flags truncation, adds the abnormal flag to labs and strips FHIR narrative
function shapeDetail(row) {
  const truncated = {}, take = k => { const a = row[k] || []; if (a.length > MAX_ROWS) { truncated[k] = true; return a.slice(0, MAX_ROWS); } return a; };
  const out = { patient: row.patient };
  for (const k of ['conditions', 'medications', 'labs', 'procedures', 'encounters', 'allergies', 'immunizations']) out[k] = take(k);
  out.labs = out.labs.map(o => { const v = num(o.value); return { code: o.code, system: o.system, display: o.display || o.code, value: v, textValue: v === null && typeof o.text_value === 'string' ? o.text_value : null,
    unit: o.unit, date: o.date, flag: labFlag(o), srcLow: num(o.lo), srcHigh: num(o.hi), srcFlag: o.interp ? String(o.interp).slice(0, 8) : null }; });
  for (const k of ['conditions', 'medications', 'procedures']) out[k] = out[k].map(x => Object.assign({}, x, { note: stripHtml(x.note) || null, display: x.display || x.code }));
  out.counts = Object.fromEntries(['conditions', 'medications', 'labs', 'procedures', 'encounters', 'allergies', 'immunizations'].map(k => [k, out[k].length]));
  out.truncated = truncated;
  return out;
}

// ---- Express wiring -----------------------------------------------------------------------------------------
const one = v => (Array.isArray(v) ? v[0] : v);
const int = (v, lo, hi, def) => { if (v === undefined || v === '') return def; const x = Math.floor(Number(v)); if (!Number.isFinite(x)) return def; return Math.min(hi, Math.max(lo, x)); };
const bad = (msg, status) => Object.assign(new Error(msg), { status });
const scopeOut = ctx => ({ patients: ctx.patients, batches: ctx.batches, asOf: ctx.asOf, ...(ctx.cohort ? { cohort: ctx.cohort } : {}) });
const populationOf = q => { const v = one(q.population !== undefined ? q.population : q.batchId); return typeof v === 'string' ? v : ''; };

// Reads the query string into checked filters. Throws a 400 for a bad value.
function readFilters(q) {
  const gender = String(one(q.gender) || '').toLowerCase();
  if (gender && !['male', 'female', 'other', 'unknown'].includes(gender)) throw bad('gender must be male, female, other or unknown', 400);
  const ageMin = int(one(q.ageMin), 0, 130, null), ageMax = int(one(q.ageMax), 0, 130, null);
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) throw bad('ageMin is larger than ageMax', 400);
  return { gender: gender || null, ageMin, ageMax, q: String(one(q.q) || '').trim().slice(0, 100), concept: String(one(q.concept) || '').trim().slice(0, 100),
    sort: Object.hasOwn(SORTS, String(one(q.sort) || 'id')) ? String(one(q.sort) || 'id') : 'id', limit: int(one(q.limit), 1, 200, 25), offset: int(one(q.offset), 0, 10000000, 0) };
}

async function list(db, q) {
  const f = readFilters(q);
  const ctx = await buildScope(db, populationOf(q));
  const s = listSql(ctx, f);
  const total = (await db.query(s.countSql, s.countParams)).rows[0].n;
  const rows = (await db.query(s.pageSql, s.params)).rows;
  return { scope: scopeOut(ctx), total, limit: f.limit, offset: f.offset,
    patients: rows.map(r => ({ id: r.id, name: r.name || null, gender: r.gender, birthDate: r.birth_date, age: r.age, conditions: r.conditions, medications: r.medications, labs: r.labs, procedures: r.procedures, encounters: r.encounters })) };
}

async function record(db, q) {
  const id = String(one(q.id) || '').trim();
  if (!id) throw bad('id is required', 400);
  const ctx = await buildScope(db, populationOf(q));
  const row = (await db.query(detailSql(ctx), [id])).rows[0];
  if (!row || !row.patient) throw bad('Patient not found in the chosen population', 404);
  return Object.assign({ scope: scopeOut(ctx) }, shapeDetail(row));
}

// readPool is a pool, or a function returning it (the pool may be made after start-up)
function register(app, readPoolOrGetter) {
  const getPool = typeof readPoolOrGetter === 'function' ? readPoolOrGetter : () => readPoolOrGetter;
  async function readOnly(work) {
    const client = await (await verifyReadOnly(getPool())).connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query('SET LOCAL statement_timeout = 60000');
      return await work(client);
    } finally { await client.query('ROLLBACK').catch(() => {}); client.release(); }
  }
  const route = (path, what, work) => app.get(path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try { res.json({ success: true, ...(await readOnly(c => work(c, req.query))) }); }
    catch (e) {
      console.error(what + ' failed:', e.status ? e.message : (e.code || 'error'));
      res.status(e.status || 500).json({ success: false, error: e.status ? e.message : what + ' failed' });
    }
  });
  route('/api/explorer/patients', 'Patient explorer list', list);
  route('/api/explorer/patient', 'Patient explorer record', record);
}

module.exports = { register, list, record, readFilters };
module.exports.pure = { fhirDay, RESOLVED_DX, ENDED_RX, stripHtml, likeEsc, labFlag, listSql, detailSql, shapeDetail };

// ---- self-test ----------------------------------------------------------------------------------------------
module.exports.selftest = () => {
  const assert = require('assert');
  assert.strictEqual(stripHtml('<div xmlns="x">Diabetes &amp; <b>HTN</b>.</div>'), 'Diabetes & HTN .');
  assert.strictEqual(likeEsc('50%_a\\b'), '50\\%\\_a\\\\b');
  // lab flags: source flag > reference range > terminology.js limit
  assert.strictEqual(labFlag({ value: 5, interp: 'H' }), 'high');
  assert.strictEqual(labFlag({ value: 5, interp: 'N', hi: 1 }), 'normal');
  assert.strictEqual(labFlag({ value: 5, hi: 4 }), 'high'); assert.strictEqual(labFlag({ value: 1, lo: 2 }), 'low'); assert.strictEqual(labFlag({ value: 3, lo: 2, hi: 4 }), 'normal');
  const hb = T.LABS.hba1c; assert.ok(hb, 'terminology.js has hba1c');
  assert.strictEqual(labFlag({ code: hb.code, value: hb.thr + 1, unit: hb.unit }), 'high'); assert.strictEqual(labFlag({ code: hb.code, value: hb.thr - 1, unit: hb.unit }), 'normal');
  assert.strictEqual(labFlag({ code: hb.code, value: hb.thr + 1, unit: 'some-other-unit' }), null);   // limit only applies in its own unit
  assert.strictEqual(labFlag({ code: 'nope', value: 3 }), null); assert.strictEqual(labFlag({ value: null }), null);
  // SQL builders: placeholders line up with the params, LIMIT / OFFSET are always the last two
  const ctx = { with: 'WITH p AS (SELECT 1), ref AS (SELECT now()::date AS d)' };
  const s = listSql(ctx, { gender: 'female', ageMin: 40, ageMax: null, q: 'a_b', concept: 'diab', sort: 'age_desc', limit: 25, offset: 50 });
  assert.deepStrictEqual(s.params, ['female', 40, '%a\\_b%', '%diab%', 25, 50]); assert.strictEqual(s.countParams.length, 4);
  assert.ok(/\$6/.test(s.pageSql) && !/\$7/.test(s.pageSql) && !/\$5/.test(s.countSql), 'placeholders match');
  assert.ok(/ORDER BY p\.age DESC/.test(s.pageSql) && /ORDER BY pg\.age DESC/.test(s.pageSql));
  const s2 = listSql(ctx, { gender: null, ageMin: null, ageMax: null, q: '', concept: '', sort: 'bogus', limit: 10, offset: 0 });
  assert.deepStrictEqual(s2.params, [10, 0]); assert.ok(!/WHERE lower/.test(s2.pageSql));
  assert.ok(/\$1/.test(detailSql(ctx)));
  assert.ok(/abatementDateTime/.test(detailSql(ctx)) && /AS resolved_date/.test(detailSql(ctx)) && /AS end_date/.test(detailSql(ctx)), 'detail query reads the resolved and end dates');
  // shapeDetail
  const big = Array.from({ length: MAX_ROWS + 1 }, (_, i) => ({ code: 'c' + i, display: null, note: '<div>x</div>' }));
  const sh = shapeDetail({ patient: { id: 'p1' }, conditions: big, medications: [], labs: [{ code: hb.code, display: 'HbA1c', value: String(hb.thr + 2), unit: hb.unit, date: '2024-01-01' }, { code: 'z', value: null, text_value: 'positive' }],
    procedures: [], encounters: [], allergies: [], immunizations: [] });
  assert.strictEqual(sh.conditions.length, MAX_ROWS); assert.ok(sh.truncated.conditions); assert.strictEqual(sh.conditions[0].display, 'c0'); assert.strictEqual(sh.conditions[0].note, 'x');
  assert.strictEqual(sh.labs[0].flag, 'high'); assert.strictEqual(sh.labs[0].value, hb.thr + 2); assert.strictEqual(sh.labs[1].textValue, 'positive'); assert.strictEqual(sh.counts.labs, 2);
  
  // readFilters: bad values are refused, good ones kept
  assert.throws(() => readFilters({ gender: 'x' }), e => e.status === 400);
  assert.throws(() => readFilters({ ageMin: '50', ageMax: '40' }), e => e.status === 400);
  const rf = readFilters({ gender: 'Female', limit: '9999', sort: 'bogus', q: ' a ' });
  assert.strictEqual(rf.gender, 'female'); assert.strictEqual(rf.limit, 200); assert.strictEqual(rf.sort, 'id'); assert.strictEqual(rf.q, 'a');
  console.log('routes-explorer.js self-test: all checks passed');
};
if (require.main === module && process.argv.includes('--selftest')) module.exports.selftest();
