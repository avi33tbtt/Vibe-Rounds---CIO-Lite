'use strict';
// PostgreSQL pool and TLS options. Taken from VibeRounds-Clinical-Analytics-App (server.js, db-ssl.js).
// DATABASE_URL wins; otherwise the separate DB_* values are used.
const fs = require('fs');
const { Pool } = require('pg');

// false without TLS; else the server certificate IS checked. DB_SSL_CA (PEM text or a file path) adds a
// certificate authority; DB_SSL_INSECURE=true turns the check off.
function sslOption(env, useSsl) {
  if (!useSsl) return false;
  const o = { rejectUnauthorized: String(env.DB_SSL_INSECURE).toLowerCase() !== 'true' };
  const ca = (env.DB_SSL_CA || '').trim();
  if (ca) o.ca = ca.includes('BEGIN CERTIFICATE') ? ca : fs.readFileSync(ca, 'utf8');
  return o;
}

function poolConfig(env = process.env) {
  const url = env.DATABASE_URL;
  if (url) {
    // Render's external URL (.render.com) needs TLS; its internal one does not.
    const useSsl = env.DB_SSL === 'true' || (env.DB_SSL !== 'false' && /\.render\.com/.test(url));
    return { connectionString: url, ssl: sslOption(env, useSsl) };
  }
  return {
    user: env.DB_USER || 'user',
    host: env.DB_HOST || 'localhost',
    database: env.DB_NAME || 'testdb',
    password: env.DB_PASSWORD || 'password',
    port: parseInt(env.DB_PORT || '5433', 10),
    ssl: sslOption(env, env.DB_SSL === 'true'),
  };
}

// Where we connect, without the password (for the start-up log)
function describeTarget(env = process.env) {
  const c = poolConfig(env);
  if (!c.connectionString) return `${c.user}@${c.host}:${c.port}/${c.database}`;
  try { const u = new URL(c.connectionString); return `${u.hostname}:${u.port || 5432}${u.pathname}`; } catch (e) { return 'unparseable DATABASE_URL'; }
}

function createPool(env = process.env) {
  if (String(env.DB_SSL_INSECURE).toLowerCase() === 'true') console.warn('DB_SSL_INSECURE=true: the database certificate is NOT checked.');
  const pool = new Pool(poolConfig(env));
  pool.on('error', e => console.error('Database pool error:', e.message));
  return pool;
}

module.exports = { sslOption, poolConfig, describeTarget, createPool };
