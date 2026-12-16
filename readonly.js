'use strict';
// Read-only database connection for AI-written SQL. Taken from VibeRounds-Clinical-Analytics-App (server.js, readonly-lock.js).
// Unlike the source there is no fallback to the read/write connection: without a verified read-only role, nothing runs.
const { Pool } = require('pg');
const { sslOption } = require('./db');

const PRIVATE_TABLES = ['users', 'sessions', 'messages', 'app_settings'];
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
  if (!pool) throw bad('No read-only database connection is configured (DATABASE_READONLY_URL). See db-readonly.sql.');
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
  END IF;
END $$;`;

module.exports = { createReadPool, verifyReadOnly, LOCK_SQL };
