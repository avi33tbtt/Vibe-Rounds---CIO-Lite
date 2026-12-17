'use strict';
// Context suggestions as guidance for the research orchestrator. The browser fetches the suggestions once, at the start of a
// research (the same AI feature as the Context suggestions panel), and sends them with every step. Here they are cleaned and
// turned into a short list of ready-made analyses for the planner. Nothing in it is trusted: codes are format-checked, only
// templates in the planner's catalog are kept, and the planner's choice still goes through the usual checks (the catalog, the
// known data values, the template preview). A suggestion only changes what the model is *told*.
//
// Self-test: node research-guide.js --selftest
const C = require('./context');

const LIM = { SETS: 3, ITEMS: 24, ANALYSES: 6, BYTES: 250000, WHY: 140 };
const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/[*`#]/g, '').trim().slice(0, n);
const usable = s => s === 'ready' || s === 'partial';   // not in this data: nothing to run

// every code, system and unit inside some parameters: the planner may copy these into its own choice
function collect(v, into) {
  if (Array.isArray(v)) v.forEach(x => collect(x, into));
  else if (isPlain(v)) Object.entries(v).forEach(([k, x]) => { if ((k === 'code' || k === 'system' || k === 'unit') && typeof x === 'string') into.add(x); else collect(x, into); });
}

// -> { diagnoses: [name], suggestions: [{ from, diagnosis, name, why, analyses: [{ template_id, parameters, timing? }] }], seen: Set }
function cleanGuidance(g, catalogIds) {
  const out = { diagnoses: [], suggestions: [], seen: new Set() };
  if (!isPlain(g) || !Array.isArray(g.sets) || JSON.stringify(g).length > LIM.BYTES) return out;
  for (const set of g.sets.slice(0, LIM.SETS)) {
    if (!isPlain(set)) continue;
    let dx;
    try { dx = C.cleanDiagnosis(set.diagnosis); } catch { continue; }
    if (dx.typed) continue;
    const name = clip(dx.display || dx.code, 80);
    out.diagnoses.push(name);
    const push = item => { if (out.suggestions.length < LIM.ITEMS && item.analyses.length) { out.suggestions.push(item); collect(item.analyses.map(a => a.parameters), out.seen); } };

    for (const e of (Array.isArray(set.elements) ? set.elements : [])) {
      if (!isPlain(e) || !usable(e.status)) continue;
      const c = C.checkCode(e.resource, e);
      if (c.error) continue;
      const unit = typeof e.unit === 'string' && e.unit.length <= 20 ? e.unit : null;
      const clean = { resource: e.resource, ...c, unit };
      const analyses = C.elementSpecs(dx, clean, unit).filter(s => catalogIds.has(s.template_id)).slice(0, LIM.ANALYSES).map(s => ({ template_id: s.template_id, parameters: s.parameters }));
      push({ from: 'element', diagnosis: name, name: clip(c.display || c.code, 80), why: clip(e.why, LIM.WHY), analyses });
    }
    for (const p of (Array.isArray(set.pathways) ? set.pathways : [])) {
      if (!isPlain(p) || !usable(p.status) || !Array.isArray(p.steps)) continue;
      const analyses = p.steps.slice(0, C.LIM.STEPS).filter(s => isPlain(s) && usable(s.status) && catalogIds.has(s.template_id) && (!s.parameters || isPlain(s.parameters)))
        .map(s => ({ template_id: s.template_id, parameters: s.parameters || {}, ...(s.timing ? { timing: clip(s.timing, 100) } : {}) }));
      push({ from: 'pathway', diagnosis: name, name: clip(p.name, 80), why: clip(p.purpose, LIM.WHY), analyses });
    }
  }
  return out;
}

function selftest() {
  const assert = require('assert');
  const ids = new Set(['test-value-distribution', 'test-trend', 'cohort-a-vs-b', 'diagnosis-frequency']);
  const dx = { system: 'http://snomed.info/sct', code: '44054006', display: 'Diabetes' };
  const g = { sets: [{ diagnosis: dx,
    elements: [
      { resource: 'Observation', system: 'LOINC', code: '4548-4', display: 'HbA1c', unit: '%', status: 'ready', why: 'control' },
      { resource: 'Observation', system: 'LOINC', code: '2339-0', display: 'Glucose', unit: 'mg/dL', status: 'unavailable' },
      { resource: 'Observation', system: 'LOINC', code: '4548-5', display: 'Wrong check digit', status: 'ready' }],
    pathways: [{ name: 'Screening', purpose: 'p', status: 'partial', steps: [
      { template_id: 'test-trend', parameters: { measure: { domain: 'observation', system: 'http://loinc.org', code: '4548-4' } }, status: 'ready', timing: 'yearly' },
      { template_id: 'drop-tables', parameters: {}, status: 'ready' }, { template_id: 'test-trend', parameters: {}, status: 'unavailable' }] }] }] };
  const r = cleanGuidance(g, ids);
  assert.deepStrictEqual(r.suggestions.map(s => [s.from, s.name, s.analyses.map(a => a.template_id)]), [['element', 'HbA1c', ['test-value-distribution', 'test-trend']], ['pathway', 'Screening', ['test-trend']]], JSON.stringify(r.suggestions));
  assert.ok(r.seen.has('4548-4') && r.seen.has('%') && !r.seen.has('2339-0'), 'only what is usable is passed on');
  assert.deepStrictEqual(r.diagnoses, ['Diabetes']);
  for (const bad of [null, 'x', {}, { sets: 'x' }, { sets: [null, { diagnosis: {} }, { diagnosis: { typed: true, display: 'x' } }] }]) assert.deepStrictEqual(cleanGuidance(bad, ids).suggestions, []);
  assert.deepStrictEqual(cleanGuidance(g, new Set()).suggestions, [], 'templates the planner cannot use are dropped');
  console.log('research-guide.js self-test: all checks passed');
}
module.exports = { cleanGuidance, LIM };
if (require.main === module && process.argv.includes('--selftest')) selftest();
