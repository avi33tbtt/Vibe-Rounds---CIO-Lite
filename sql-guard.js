'use strict';
// Guard for SQL written by an AI model. Taken from VibeRounds-Clinical-Analytics-App (security.js, analytics.js).
// It is the first barrier only: the query must also run on the read-only connection (readonly.js).
// Two fixes on top of the source: quoted names are read correctly, and functions that run SQL held in a string are refused.
// Self-test: node sql-guard.js --selftest

const MAX_SQL = 8000, MODES = ['v1', 'v2', 'v4'];
const INSURANCE_MODES = ['v2', 'v4'], INSURANCE_NA = 'insurance data is coded by construction; use V2 or V4';
const EVENT_DATES = ['onset_date', 'effective_date', 'prescribed_date', 'performed_date', 'start_date', 'end_date', 'occurrence_date', 'period_start', 'period_end', 'service_start'];
const CODE_COLS = ['code', 'code_system', 'medication_code', 'vaccine_code'];
const BIRTH_COLS = ['birth_date', 'ref'];                                  // age needs these; V1 uses no dates at all
const NOT_ALLOWED_TABLES = /(?<![A-Za-z0-9_])(?:fhir_[a-z_0-9]*|snomed_[a-z_0-9]*|cohorts|concept_overrides|pico_templates|code_enrichment|pg_[a-z_]+|information_schema)(?![A-Za-z0-9_])/i;
const JSON_DATE_KEY = /date|period|time|issued|authored|recorded|onset|effective|occurrence/i;

const USES_INSURANCE = /\b(?:from|join)\s+(?:[a-z_]\w*(?:\s+(?:as\s+)?[a-z_]\w*)?\s*,\s*)*(?:cv|cl)\b(?!\s*\.)/i;

const MAX_LEN = 20000;
const FORBIDDEN = [
  'insert', 'update', 'delete', 'merge', 'truncate', 'drop', 'alter', 'create', 'grant', 'revoke', 'copy', 'call', 'do', 'execute',
  'prepare', 'deallocate', 'declare', 'fetch', 'move', 'set', 'reset', 'show', 'vacuum', 'analyze', 'cluster', 'reindex', 'refresh',
  'comment', 'lock', 'listen', 'notify', 'unlisten', 'begin', 'commit', 'rollback', 'savepoint', 'into', 'security',
  'set_config', 'pg_sleep', 'nextval', 'setval', 'lastval', 'dblink', 'lo_import', 'lo_export', 'lo_create', 'lo_unlink',
  'ts_stat', 'ts_rewrite', 'pg_terminate_backend', 'pg_cancel_backend', 'pg_reload_conf', 'pg_rotate_logfile', 'pg_switch_wal',
  'users', 'sessions', 'saved_sessions', 'saved_queries', 'saved_chats', 'pattern_queries', 'pattern_runs', 'audit_log', 'app_settings', 'information_schema'
];
const FORBIDDEN_RE = new RegExp(`(?<![A-Za-z0-9_])(?:${FORBIDDEN.join('|')})(?![A-Za-z0-9_])`, 'i');
const FORBIDDEN_PREFIX_RE = /(?<![A-Za-z0-9_])(?:pg_[a-z_]+|lo_[a-z_]+|current_setting|[a-z_]*_to_xml[a-z_]*)(?![A-Za-z0-9_])/i;   // pg_read_file, pg_ls_dir, pg_catalog tables, lo_* ...

// Replace the content of '...' strings with nothing (so words inside text such as 'do not use' are not mistaken for SQL).
// Returns null when a string is not closed.
function stripStrings(s) {
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === "'") {
      i++;
      for (;;) {
        if (i >= s.length) return null;
        if (s[i] === "'") { if (s[i + 1] === "'") { i += 2; continue; } i++; break; }
        i++;
      }
      out += "''";
    } else if (c === '"') {                       // quoted identifier: keep its text so a quoted "users" is still caught
      const j = s.indexOf('"', i + 1);
      if (j < 0) return null;
      out += ' ' + s.slice(i + 1, j) + ' '; i = j + 1;
    } else { out += c; i++; }
  }
  return out;
}

function checkCriteria(sql) {
  if (sql === undefined || sql === null || String(sql).trim() === '') return { ok: true, sql: '' };
  if (typeof sql !== 'string') return { ok: false, error: 'Cohort criteria must be text.' };
  const s = sql.trim();
  if (s.length > MAX_LEN) return { ok: false, error: `Cohort criteria is too long (limit ${MAX_LEN} characters).` };
  if (s.includes('\u0000')) return { ok: false, error: 'Cohort criteria contains an invalid character.' };
  if (/(^|[^A-Za-z0-9_])[eE]'/.test(s) || /(^|[^A-Za-z0-9_])[uU]&['"]/.test(s)) return { ok: false, error: "Escape-style strings (E'...' and U&'...') are not allowed in cohort criteria." };
  if (/\$[A-Za-z_]*\$/.test(s)) return { ok: false, error: 'Dollar-quoted strings are not allowed in cohort criteria.' };
  const body = stripStrings(s);
  if (body === null) return { ok: false, error: 'Cohort criteria has an unclosed quote.' };
  if (body.includes(';')) return { ok: false, error: 'Only one expression is allowed: remove the semicolon (;).' };
  if (body.includes('--') || body.includes('/*') || body.includes('*/')) return { ok: false, error: 'SQL comments are not allowed in cohort criteria.' };
  let depth = 0;
  for (const ch of body) { if (ch === '(') depth++; else if (ch === ')') { depth--; if (depth < 0) return { ok: false, error: 'Cohort criteria has an unmatched ")".' }; } }
  if (depth !== 0) return { ok: false, error: 'Cohort criteria has an unmatched "(".' };
  const bad = body.match(FORBIDDEN_RE) || body.match(FORBIDDEN_PREFIX_RE);
  if (bad) return { ok: false, error: `Cohort criteria is read-only: "${bad[0]}" is not allowed.` };
  return { ok: true, sql: s };
}

// ---- checks ------------------------------------------------------------------------------------------------------
const wordRe = names => new RegExp(`(?<![A-Za-z0-9_])(?:${names.join('|')})(?![A-Za-z0-9_])`, 'i');

// -> { ok: true, sql } | { ok: false, error }
function checkQuery(sql, mode) {
  if (!MODES.includes(mode)) return { ok: false, error: 'mode must be one of ' + MODES.join(', ') };
  if (typeof sql !== 'string' || !sql.trim()) return { ok: false, error: 'The query is empty.' };
  const s = sql.trim().replace(/;+\s*$/, '');                               // one trailing semicolon is harmless; anything else is refused below
  if (s.length > MAX_SQL) return { ok: false, error: `The query is too long (limit ${MAX_SQL} characters).` };
  const g = checkCriteria(s);                                               // single statement, no comments / dollar quotes / E'' strings, no write / DDL / session / file / sleep words, no app tables
  if (!g.ok) return { ok: false, error: g.error.replace('Cohort criteria', 'The query') };
  if (!/^\s*(?:select|with)\b/i.test(s)) return { ok: false, error: 'The query must start with SELECT (or WITH).' };
  const body = stripStrings(s);   // understands "quoted names", so an apostrophe inside one cannot hide a table
  const hit = body.match(NOT_ALLOWED_TABLES);
  if (hit) return { ok: false, error: `Use only the views p, dx, ob, rx, pr, en, al, im, cv, cl and ref (not "${hit[0]}"): they are already limited to the selected population and cohort.` };
  if (!INSURANCE_MODES.includes(mode) && USES_INSURANCE.test(body)) return { ok: false, error: `${mode.toUpperCase()} cannot read cv or cl: ${INSURANCE_NA}.` };
  const lits = [...s.matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1]);
  if (mode !== 'v4') {
    const d = body.match(wordRe(EVENT_DATES));
    if (d) return { ok: false, error: `${mode.toUpperCase()} does not use dates: "${d[0]}" is not allowed.` };
    if (lits.some(l => JSON_DATE_KEY.test(l) && /^[A-Za-z]+$/.test(l))) return { ok: false, error: `${mode.toUpperCase()} does not use dates: a date field of the FHIR JSON is read in the query.` };
  }
  if (mode === 'v1') {
    const c = body.match(wordRe([...CODE_COLS, ...BIRTH_COLS]));
    if (c) return { ok: false, error: `V1 matches text only: "${c[0]}" is not allowed (no codes, no dates).` };
    if (/->>\s*'(?:code|system|version)'|->\s*\d+\s*->\s*'(?:code|system)'/i.test(s)) return { ok: false, error: "V1 matches text only: do not read the FHIR 'code' or 'system' values, use the display text." };
    if (lits.some(l => /\d{5,}/.test(l))) return { ok: false, error: 'V1 matches text only: a code-like number was used. Search the display text instead.' };
  }
  return { ok: true, sql: s };
}

function selftest() {
  const assert = require('assert');
  const ok = (s, m = 'v2') => assert.ok(checkQuery(s, m).ok, 'should pass: ' + s), no = (s, m = 'v2') => assert.ok(!checkQuery(s, m).ok, 'should be refused: ' + s);
  ok('SELECT gender, count(DISTINCT patient_id) FROM p GROUP BY gender;');
  ok("WITH a AS (SELECT patient_id FROM dx WHERE code = '44054006') SELECT count(*) FROM a");
  ok("SELECT count(*) FROM dx WHERE j->'code'->>'text' ILIKE '%do not delete%'", 'v1');
  ok('SELECT date_part(\'year\', onset_date), count(*) FROM dx GROUP BY 1', 'v4');
  for (const s of ['', 'DELETE FROM p', 'SELECT 1; DROP TABLE p', 'SELECT 1 -- x', 'SELECT * FROM users', 'SELECT * FROM "users"', 'SELECT * FROM fhir_patient_x',
    'SELECT * FROM pg_roles', "SELECT pg_sleep(9)", "SELECT set_config('a', 'b', false)", 'SELECT * INTO t FROM p',
    `SELECT 1 AS "a'", (SELECT count(*) FROM fhir_patient_x) AS "'b"`,
    "SELECT query_to_xml('select * from fhir_patient_x', true, true, '')", "SELECT * FROM ts_stat('select 1')"]) no(s);
  no('SELECT count(*) FROM dx WHERE onset_date > now()');
  no("SELECT count(*) FROM dx WHERE code = '44054006'", 'v1');
  no('SELECT count(*) FROM cv', 'v1');
  no('SELECT 1', 'v3');
  console.log('sql-guard.js self-test: all checks passed');
}

module.exports = { checkQuery, checkCriteria, MODES, MAX_SQL };
if (require.main === module && process.argv.includes('--selftest')) selftest();
