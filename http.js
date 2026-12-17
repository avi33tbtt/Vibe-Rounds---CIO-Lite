'use strict';
// Security headers, Host check, body limits and listen address.
// Taken from VibeRounds-Clinical-Analytics-App (http-headers.js, http-limits.js).
const express = require('express');

const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];

const allowedHostList = (env = process.env) => {
  const named = [...String(env.COHORT_ALLOWED_HOSTS || '').split(','), env.RENDER_EXTERNAL_HOSTNAME || ''].map(h => h.trim().toLowerCase()).filter(Boolean);
  if (named.length) return [...new Set([...named, ...LOOPBACK])];
  return env.RENDER ? null : LOOPBACK.slice();
};
const hostOnly = h => { const m = typeof h === 'string' && /^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i.exec(h.trim()); return m ? m[1].toLowerCase() : ''; };

function securityHeaders(env = process.env) {
  const list = allowedHostList(env), hosts = list && new Set(list);
  return (req, res, next) => {
    res.removeHeader('X-Powered-By');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP, 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    if (req.headers['x-forwarded-proto'] === 'https' || (req.socket && req.socket.encrypted)) res.set('Strict-Transport-Security', 'max-age=15552000');
    if (hosts && !hosts.has(hostOnly(req.headers.host))) return res.status(421).json({ success: false, code: 'BAD_HOST', error: 'This host name is not allowed. Set COHORT_ALLOWED_HOSTS.' });
    next();
  };
}

// Only the FHIR import may send a large body (IMPORT_MAX_BYTES); everything else gets JSON_MAX_BYTES.
const IMPORT_ROUTES = new Set(['/api/import-fhir']);
function jsonParser(env = process.env) {
  const small = express.json({ limit: env.JSON_MAX_BYTES || '1mb' });
  const imports = express.json({ limit: env.IMPORT_MAX_BYTES || '512mb' });
  // Saving a session sends the Output tables (the route checks its own limit, SESSION_MAX_BYTES, default 20mb)
  const sessions = express.json({ limit: '25mb' });
  const saving = req => (req.method === 'POST' && req.path === '/api/sessions') || (req.method === 'PUT' && /^\/api\/sessions\/\d{1,18}$/.test(req.path));
  return (req, res, next) => (req.method === 'POST' && IMPORT_ROUTES.has(req.path) ? imports : saving(req) ? sessions : small)(req, res, next);
}

// HOST if set, else all interfaces on Render, else this machine only
const listenHost = (env = process.env) => (env.HOST && env.HOST.trim()) || (env.RENDER ? '0.0.0.0' : '127.0.0.1');

module.exports = { CSP, allowedHostList, hostOnly, securityHeaders, IMPORT_ROUTES, jsonParser, listenHost };
