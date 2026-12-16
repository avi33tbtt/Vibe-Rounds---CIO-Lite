'use strict';
// Import password lock and import routes. Taken from VibeRounds-Clinical-Analytics-App (server.js).
const crypto = require('crypto');
const { normPath } = require('./auth');

// Routes that write data. They need the data:import permission (sign-in gate) AND the import password.
const GATED = new Set(['/api/import-fhir', '/api/init-schema']);
const sha = v => crypto.createHash('sha256').update(String(v)).digest();
const sameSecret = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

// Mount after the sign-in gate and before the body parser, so a refused request never has its body read.
// Fail closed: with no IMPORT_PASSWORD set, imports are refused.
function passwordGate(env = process.env) {
  const fails = new Map();   // ip -> { n, until }: 10 wrong passwords lock that address for 5 minutes
  return (req, res, next) => {
    if (req.method !== 'POST' || !GATED.has(normPath(req.path))) return next();
    const expected = env.IMPORT_PASSWORD;
    if (!expected) return res.status(503).json({ success: false, error: 'Imports are locked: set IMPORT_PASSWORD on the server and restart.' });
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || '?';
    const f = fails.get(ip);
    if (f && f.until > Date.now()) return res.status(429).json({ success: false, error: 'Too many wrong passwords. Try again in a few minutes.' });
    const given = req.get('x-import-password');
    if (given && sameSecret(given, expected)) { fails.delete(ip); return next(); }
    if (given) {   // only a wrong password counts, not a missing one
      const n = (f && !f.until ? f.n : 0) + 1;
      fails.set(ip, { n, until: n >= 10 ? Date.now() + 5 * 60 * 1000 : 0 });
    }
    res.status(401).json({ success: false, code: 'IMPORT_PASSWORD_REQUIRED', error: given ? 'Wrong import password.' : 'Import password required.' });
  };
}

module.exports = { GATED, passwordGate };
