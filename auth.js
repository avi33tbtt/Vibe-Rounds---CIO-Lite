'use strict';
// Sign-in: roles, password hashing, session cookie, failed-login throttle, users and sessions storage.
// Taken from VibeRounds-Clinical-Analytics-App (security.js). Also the sign-in gate and /api/auth/* routes.
const crypto = require('crypto');
const path = require('path');
const scrypt = require('util').promisify(crypto.scrypt);

const ROLES = {
  admin: { label: 'Administrator', permissions: ['*'] },
  // Can sign in and look, but cannot import data or set up the database
  reviewer: { label: 'Clinical reviewer', permissions: ['app:access'] }
};
const DEFAULT_ROLE = 'admin';

function can(user, permission) {
  const role = user && ROLES[user.role];
  if (!role) return false;                       // unknown or removed role: no access
  return role.permissions.includes('*') || role.permissions.includes(permission);
}
const permissionsOf = user => (ROLES[user.role] ? ROLES[user.role].permissions.slice() : []);

// ---- passwords -----------------------------------------------------------------------------------------------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };
const MIN_PASSWORD = 12;

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const dk = await scrypt(String(pw), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), dk.toString('base64')].join('$');
}
async function verifyPassword(pw, stored) {
  try {
    const [alg, N, r, p, salt, hash] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const want = Buffer.from(hash, 'base64');
    const dk = await scrypt(String(pw), Buffer.from(salt, 'base64'), want.length, { N: +N, r: +r, p: +p });
    return dk.length === want.length && crypto.timingSafeEqual(dk, want);
  } catch (e) { return false; }
}
function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  if (pw.length > 256) return 'Password is too long (256 characters at most).';
  return null;
}
const normEmail = e => String(e || '').trim().toLowerCase();
const validEmail = e => e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// ---- cookies / tokens ----------------------------------------------------------------------------------------
const COOKIE = 'cio_session';
const sha256hex = v => crypto.createHash('sha256').update(String(v)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    if (!k || k in out) return;
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch (e) { out[k] = part.slice(i + 1).trim(); }
  });
  return out;
}
function setSessionCookie(res, token, maxAgeSec, secure) {
  res.append('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`);
}
function clearSessionCookie(res, secure) {
  res.append('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
}

// ---- failed-login throttle (in memory, per IP + email) ---------------------------------------------------------
// 8 wrong passwords inside 15 minutes block that IP + email pair for the rest of the window. Per pair (not per account),
// so a stranger cannot lock the real admin out by guessing from another address.
function makeThrottle({ max = 8, windowMs = 15 * 60 * 1000, now = () => Date.now() } = {}) {
  const m = new Map();
  return {
    blocked(key) { const f = m.get(key); return !!(f && f.until > now() && f.n >= max); },
    retryAfterSec(key) { const f = m.get(key); return f ? Math.max(1, Math.ceil((f.until - now()) / 1000)) : 0; },
    fail(key) {
      const t = now(), f = m.get(key);
      if (!f || f.until <= t) m.set(key, { n: 1, until: t + windowMs }); else f.n++;
      if (m.size > 5000) for (const [k, v] of m) if (v.until <= t) m.delete(k);
    },
    ok(key) { m.delete(key); }
  };
}

// ---- storage (PostgreSQL). The self-test swaps in an in-memory store with the same methods. -------------------------
function pgStore(getPool) {
  const q = (sql, params) => getPool().query(sql, params);
  return {
    async init() {
      await q(`CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'admin',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_login_at TIMESTAMPTZ)`);
      await q('CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email))');
      await q(`CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        expires_at TIMESTAMPTZ NOT NULL,
        ip TEXT, user_agent TEXT)`);
      await q('CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id)');
    },
    async countUsers() { return (await q('SELECT count(*)::int AS n FROM users')).rows[0].n; },
    async findByEmail(email) { return (await q('SELECT id, email, password_hash, role, is_active FROM users WHERE lower(email) = $1', [email])).rows[0] || null; },
    async createUser({ email, hash, role }) { return (await q('INSERT INTO users (email, password_hash, role) VALUES ($1, $2, $3) RETURNING id', [email, hash, role])).rows[0].id; },
    async setPassword(id, hash) { await q('UPDATE users SET password_hash = $2 WHERE id = $1', [id, hash]); },
    async touchLogin(id) { await q('UPDATE users SET last_login_at = now() WHERE id = $1', [id]); },
    async createSession({ tokenHash, userId, ttlSec, ip, ua }) {
      await q(`INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent) VALUES ($1, $2, now() + ($3 || ' seconds')::interval, $4, $5)`, [tokenHash, userId, String(ttlSec), ip, ua]);
    },
    async findSession(tokenHash) {
      return (await q(`SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
                       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active`, [tokenHash])).rows[0] || null;
    },
    async deleteSession(tokenHash) { await q('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]); },
    async deleteUserSessions(userId, exceptHash) { await q('DELETE FROM sessions WHERE user_id = $1 AND ($2::text IS NULL OR token_hash <> $2)', [userId, exceptHash || null]); },
    async purgeExpired() { await q('DELETE FROM sessions WHERE expires_at <= now()'); }
  };
}

// Path as the router may see it: lower case, no trailing slash
const normPath = p => p.toLowerCase().replace(/\/+$/, '') || '/';
const requiredPermission = (method, p) => {
  // Deleting imported data is for those who may import it
  if (method === 'DELETE' && /^\/api\/(batches|batch-groups)\//.test(normPath(p))) return 'data:import';
  // Changing reference ranges is for administrators; anyone signed in can read them
  if (method === 'DELETE' && /^\/api\/overrides\//.test(normPath(p))) return 'settings:write';
  // Cohorts apply to everyone's queries: changing them is for administrators
  if (method !== 'GET' && method !== 'HEAD' && /^\/api\/cohorts(\/|$)/.test(normPath(p))) return 'settings:write';
  if (method !== 'POST') return 'app:access';
  if (/^\/api\/(import-fhir|init-schema|ehr\/(test|fetch|jobs\/[^/]+\/cancel))$/.test(normPath(p))) return 'data:import';
  if (/^\/api\/(overrides|lab-ranges\/settings|lab-ranges\/import)$/.test(normPath(p))) return 'settings:write';
  return /^\/api\/llm\//.test(normPath(p)) ? 'settings:write' : 'app:access';   // only administrators hold it
};

// getPool is a function so the pool can be created after this is registered.
function setup(app, getPool, { store: injected, env = process.env, logger = console } = {}) {
  const store = injected || pgStore(getPool);
  const ttlSec = Math.max(1, Number(env.SESSION_HOURS) || 12) * 3600;
  const throttle = makeThrottle();
  const disabled = env.AUTH_DISABLED === 'true' && env.NODE_ENV !== 'production';
  if (env.AUTH_DISABLED === 'true' && !disabled) logger.warn('AUTH_DISABLED is ignored when NODE_ENV=production.');
  if (disabled) logger.warn('WARNING: AUTH_DISABLED=true. Authentication is OFF. Development only.');
  if (env.TRUST_PROXY === '1' || env.RENDER) app.set('trust proxy', 1);

  const json = require('express').json({ limit: '10kb' });
  const noStore = (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };
  const tokenOf = req => parseCookies(req.headers.cookie)[COOKIE] || null;
  const clientIp = req => req.ip || (req.socket && req.socket.remoteAddress) || '?';
  const publicUser = u => ({ id: u.id, email: u.email, role: u.role, roleLabel: ROLES[u.role] ? ROLES[u.role].label : u.role, permissions: permissionsOf(u) });

  // Cross-site request forgery: SameSite=Lax already keeps the cookie off cross-site POSTs; this also refuses any state-changing
  // request whose Origin header names another host.
  function sameOrigin(req) {
    const o = req.get('origin');
    if (!o) return true;
    try { return new URL(o).host === req.get('host'); } catch (e) { return false; }
  }

  const PUBLIC = new Set(['/login', '/styles.css', '/api/auth/login', '/api/auth/logout', '/api/auth/me']);

  // The gate. It must be registered before the body parser and the import password gate. Anything not listed in PUBLIC
  // needs a session, however the path is spelt (/API/..., trailing slash, encoded characters).
  app.use(async (req, res, next) => {
    try {
      if (disabled || req.method === 'OPTIONS' || PUBLIC.has(req.path)) return next();
      const p = normPath(req.path);
      const wantsPage = req.method === 'GET' && p !== '/api' && !p.startsWith('/api/');
      const tok = tokenOf(req);
      const user = tok ? await store.findSession(sha256hex(tok)) : null;
      if (!user) {
        if (wantsPage) return res.redirect(302, '/login');
        res.set('Cache-Control', 'no-store');
        return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', error: 'Sign in required.' });
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) return res.status(403).json({ success: false, code: 'BAD_ORIGIN', error: 'Cross-site request refused.' });
      if (!can(user, requiredPermission(req.method, p))) return res.status(403).json({ success: false, code: 'FORBIDDEN', error: 'Your role is not allowed to do this.' });
      req.user = user;
      if (wantsPage) res.set('Cache-Control', 'no-store');
      next();
    } catch (err) {
      logger.error('Auth gate error:', err.message);
      res.status(500).json({ success: false, error: 'Authentication check failed.' });
    }
  });

  app.get('/login', (req, res) => { res.set('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'public', 'login.html')); });

  // A password to compare against when the email is unknown, so "no such user" and "wrong password" take the same time.
  let dummyHash = null;
  const getDummy = async () => dummyHash || (dummyHash = await hashPassword(crypto.randomBytes(12).toString('hex')));

  app.post('/api/auth/login', noStore, json, async (req, res) => {
    try {
      if (!sameOrigin(req)) return res.status(403).json({ success: false, error: 'Cross-site request refused.' });
      const email = normEmail(req.body && req.body.email), password = req.body && req.body.password;
      if (!email || typeof password !== 'string' || !password) return res.status(400).json({ success: false, error: 'Enter your email and password.' });
      const key = clientIp(req) + '|' + email;
      if (throttle.blocked(key)) { res.set('Retry-After', String(throttle.retryAfterSec(key))); return res.status(429).json({ success: false, error: 'Too many failed attempts. Try again in a few minutes.' }); }
      const user = await store.findByEmail(email);
      const ok = await verifyPassword(password.slice(0, 256), user ? user.password_hash : await getDummy());
      if (!user || !ok || !user.is_active) { throttle.fail(key); return res.status(401).json({ success: false, code: 'BAD_CREDENTIALS', error: 'Wrong email or password.' }); }
      throttle.ok(key);
      const token = newToken();
      await store.createSession({ tokenHash: sha256hex(token), userId: user.id, ttlSec, ip: clientIp(req), ua: String(req.get('user-agent') || '').slice(0, 300) });
      await store.touchLogin(user.id);
      setSessionCookie(res, token, ttlSec, req.secure);
      res.json({ success: true, user: publicUser(user) });
    } catch (err) { logger.error('Login error:', err.message); res.status(500).json({ success: false, error: 'Sign-in failed.' }); }
  });

  app.post('/api/auth/logout', noStore, async (req, res) => {
    try {
      if (!sameOrigin(req)) return res.status(403).json({ success: false, error: 'Cross-site request refused.' });
      const tok = tokenOf(req);
      const who = tok ? await store.findSession(sha256hex(tok)) : null;
      if (tok) await store.deleteSession(sha256hex(tok));
      clearSessionCookie(res, req.secure);
      res.json({ success: true });
    } catch (err) { logger.error('Logout error:', err.message); res.status(500).json({ success: false, error: 'Sign-out failed.' }); }
  });

  app.get('/api/auth/me', noStore, async (req, res) => {
    try {
      if (disabled) return res.json({ success: true, user: publicUser({ id: 0, email: 'auth-disabled@localhost', role: DEFAULT_ROLE }) });
      const tok = tokenOf(req);
      const user = tok ? await store.findSession(sha256hex(tok)) : null;
      if (!user) return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', error: 'Sign in required.' });
      res.json({ success: true, user: publicUser(user) });
    } catch (err) { logger.error('Auth me error:', err.message); res.status(500).json({ success: false, error: 'Could not read the session.' }); }
  });

  app.post('/api/auth/change-password', noStore, json, async (req, res) => {
    try {
      if (!req.user) return res.status(401).json({ success: false, code: 'AUTH_REQUIRED', error: 'Sign in required.' });
      const { currentPassword, newPassword } = req.body || {};
      const problem = passwordProblem(newPassword);
      if (problem) return res.status(400).json({ success: false, error: problem });
      const row = await store.findByEmail(normEmail(req.user.email));
      if (!row || !(await verifyPassword(String(currentPassword || '').slice(0, 256), row.password_hash))) { return res.status(401).json({ success: false, code: 'BAD_CREDENTIALS', error: 'Current password is wrong.' }); }
      await store.setPassword(row.id, await hashPassword(newPassword));
      await store.deleteUserSessions(row.id, sha256hex(tokenOf(req)));       // sign out every other device
      res.json({ success: true });
    } catch (err) { logger.error('Change password error:', err.message); res.status(500).json({ success: false, error: 'Could not change the password.' }); }
  });

  // Call once at start, after the database is reachable: creates the tables and the first admin.
  async function ready() {
    await store.init();
    await store.purgeExpired();
    const t = setInterval(() => store.purgeExpired().catch(() => {}), 60 * 60 * 1000); if (t.unref) t.unref();
    const email = normEmail(env.ADMIN_EMAIL), pw = env.ADMIN_PASSWORD;
    if (email && pw) {
      if (!validEmail(email)) throw new Error('ADMIN_EMAIL is not a valid email address.');
      const problem = passwordProblem(pw);
      if (problem) throw new Error('ADMIN_PASSWORD: ' + problem);
      const existing = await store.findByEmail(email);
      if (!existing) { await store.createUser({ email, hash: await hashPassword(pw), role: 'admin' }); logger.log(`Auth: created admin account ${email}`); }
      else if (env.ADMIN_RESET_PASSWORD === 'true') { await store.setPassword(existing.id, await hashPassword(pw)); await store.deleteUserSessions(existing.id); logger.log(`Auth: password reset for ${email}. Remove ADMIN_RESET_PASSWORD now.`); }
    }
    if (!disabled && (await store.countUsers()) === 0) logger.warn('Auth: there are no users, so nobody can sign in. Set ADMIN_EMAIL and ADMIN_PASSWORD (12+ characters) in .env and restart.');
  }

  return { ready, store };
}

module.exports = { ROLES, DEFAULT_ROLE, COOKIE, can, permissionsOf, hashPassword, verifyPassword, passwordProblem, normEmail, validEmail, sha256hex, newToken, parseCookies, setSessionCookie, clearSessionCookie, makeThrottle, pgStore, normPath, requiredPermission, setup };
