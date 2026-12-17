'use strict';
// Read-only database connection for AI-written SQL. Taken from VibeRounds-Clinical-Analytics-App (server.js, readonly-lock.js).
// Unlike the source there is no fallback to the read/write connection: without a verified read-only role, nothing runs.
const { Pool } = require('pg');
const { sslOption } = require('./db');

const PRIVATE_TABLES = ['users', 'sessions', 'messages', 'app_settings', 'saved_queries', 'saved_chats', 'concept_overrides', 'cohorts', 'lite_cohorts', 'analytics_templates', 'saved_sessions'];
const bad = msg => Object.assign(new Error(msg), { status: 503 });

// null when no read-only connection is configured
function createReadPool(env = process.env) {
  const url = env.DATABASE_READONLY_URL;
  if (!url && !env.DB_RO_USER) return null;
  const useSsl = env.DB_SSL === 'true' || (env.DB_SSL !== 'false' && !!url && /\.render\.com/.test(url));
  const where = url ? { connectionString: url } : { user: env.DB_RO_USER, password: env.DB_RO_PASSWORD || '', host: env.DB_HOST || 'localhost',
    database: env.DB_NAME || 'testdb', port: parseInt(env.DB_PORT || '5433', 10) };
  const pool = new Pool({ ...where, ssl: sslOption(env, useSsl), statement_timeout: 60000 });
  pool.on('error', e => console.error('Read-only pool error:', e.message));
  return pool;
}

// Throws (status 503) unless the role is not a superuser, can write to no table and cannot read the private tables
async function verifyReadOnly(pool) {
  if (!pool) throw bad('No read-only database connection is available. The app tries to create the role cio_readonly itself at start-up (check the start-up log for why it could not); otherwise set DATABASE_READONLY_URL (see db-readonly.sql).');
  const r = await pool.query(`SELECT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) AS su,
    count(*) FILTER (WHERE has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE') OR has_any_column_privilege(c.oid, 'INSERT, UPDATE'))::int AS writable,
    count(*) FILTER (WHERE c.relname = ANY($1) AND has_any_column_privilege(c.oid, 'SELECT'))::int AS private
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')`, [PRIVATE_TABLES]);
  const x = r.rows[0];
  if (x.su) throw bad('The read-only connection is a superuser. Use the role from db-readonly.sql.');
  if (x.writable) throw bad(`The read-only connection can write to ${x.writable} table(s). Use the role from db-readonly.sql.`);
  if (x.private) throw bad('The read-only connection can read sign-in, message or settings tables. Restart the app, or revoke them.');
  return pool;
}

// Run with the owner connection after the private tables exist. Does nothing when the role or a table is missing.
const LOCK_SQL = `
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cio_readonly') THEN
    FOREACH t IN ARRAY ARRAY[${PRIVATE_TABLES.map(t => `'${t}'`).join(', ')}] LOOP
      IF to_regclass('public.' || t) IS NOT NULL THEN EXECUTE format('REVOKE ALL ON public.%I FROM cio_readonly', t); END IF;
    END LOOP;
    -- Code enrichment is read by the coverage report (not a fhir_* table, so it is granted here)
    IF to_regclass('public.code_enrichment') IS NOT NULL THEN GRANT SELECT ON public.code_enrichment TO cio_readonly; END IF;
  END IF;
END $$;`;


// ---- Automatic set-up (when DATABASE_READONLY_URL is not given) ----
// Creates the SELECT-only role cio_readonly through the app's own connection and returns a pool that uses it.
// Needs a database user that may create roles (an owner on most hosted databases). The password is not asked for:
// it is derived from the secret (SETTINGS_SECRET or ADMIN_PASSWORD), so it stays the same between restarts.
// Returns null, and logs why, when it cannot: then DATABASE_READONLY_URL and db-readonly.sql are the way.
const ROLE = 'cio_readonly';
function readUrl(env, password) {
  if (env.DATABASE_URL) { const u = new URL(env.DATABASE_URL); u.username = ROLE; u.password = password; return { DATABASE_READONLY_URL: u.toString() }; }
  return { DB_RO_USER: ROLE, DB_RO_PASSWORD: password };
}
// True when the read-only URL logs in as the same database user as DATABASE_URL (the owner, which can write)
function sameLogin(env = process.env) {
  try {
    const a = new URL(env.DATABASE_READONLY_URL), b = new URL(env.DATABASE_URL);
    return decodeURIComponent(a.username) === decodeURIComponent(b.username);
  } catch { return false; }
}
// force: ignore a DATABASE_READONLY_URL / DB_RO_USER that was given (it was refused) and use the automatic role
async function autoSetup(pool, env = process.env, force = false) {
  if (!force && (env.DATABASE_READONLY_URL || env.DB_RO_USER)) return null;   // set by hand: createReadPool handles it
  const secret = env.SETTINGS_SECRET || env.ADMIN_PASSWORD;
  if (!pool || !secret) { console.error('Read-only role not created: set ADMIN_PASSWORD or SETTINGS_SECRET, or DATABASE_READONLY_URL.'); return null; }
  const pw = require('crypto').createHmac('sha256', secret).update('cio-lite-readonly-role').digest('hex').slice(0, 48);   // hex only: safe inside SQL
  try {
    await pool.query(`
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${ROLE}') THEN
    CREATE ROLE ${ROLE} LOGIN PASSWORD '${pw}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;
ALTER ROLE ${ROLE} WITH LOGIN PASSWORD '${pw}';
ALTER ROLE ${ROLE} SET default_transaction_read_only = on;
ALTER ROLE ${ROLE} SET statement_timeout = '60s';
ALTER ROLE ${ROLE} SET idle_in_transaction_session_timeout = '60s';
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO ${ROLE}', current_database()); END $$;
GRANT USAGE ON SCHEMA public TO ${ROLE};
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'fhir\\_%' LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO ${ROLE}', t);
  END LOOP;
END $$;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO ${ROLE};`);
    console.log('Read-only role ready (created or updated by the app).');
    return createReadPool({ ...env, ...readUrl(env, pw) });
  } catch (e) {
    console.error('Could not create the read-only role automatically:', e.message || e.code, '- create it by hand with db-readonly.sql and set DATABASE_READONLY_URL.');
    return null;
  }
}

module.exports = { createReadPool, verifyReadOnly, LOCK_SQL, autoSetup, sameLogin };
