'use strict';
// Text keys and domains of code enrichment, shared by the coverage report (routes-enrichment.js) and the V3 / V5 join (custom-views.js).
// Taken from VibeRounds-Clinical-Analytics-App (analytics.js, commit 433ff95).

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

// An enrichment counts only when a person approved or edited it, it is confirmed, and it carries a code
const ENRICH_OK = `status IN ('approved', 'edited') AND assertion = 'confirmed' AND btrim(code) <> ''`;
const DEFAULT_ENRICH = ['dx'];

// undefined / empty -> null; 'all' or a list of domains -> the list in a fixed order; anything else is an error
function normalizeEnrich(v) {
  if (v === undefined || v === null || v === '' || v === false) return null;
  const all = Object.keys(ENRICH_DOMAINS), list = v === 'all' ? all : v;
  if (!Array.isArray(list)) throw Object.assign(new Error("enrich must be 'all' or a list of domains"), { status: 400 });
  const unknown = list.find(d => !all.includes(d));
  if (unknown !== undefined) throw Object.assign(new Error('enrich: unknown domain (use ' + all.join(', ') + ')'), { status: 400 });
  return list.length ? all.filter(d => list.includes(d)) : null;
}

module.exports = { normSql, ENRICH_DOMAINS, ENRICH_OK, DEFAULT_ENRICH, normalizeEnrich };
