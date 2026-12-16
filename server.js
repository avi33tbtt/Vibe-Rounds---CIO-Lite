'use strict';
require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const { createPool, describeTarget } = require('./db');
const { securityHeaders, jsonParser, listenHost } = require('./http');
const auth = require('./auth');
const dbRoutes = require('./routes-db');
const syntheticRoutes = require('./routes-synthetic');
const llm = require('./llm');
const readOnly = require('./readonly');
const customRoutes = require('./routes-custom');
const importRoutes = require('./routes-import');
const { passwordGate } = importRoutes;
const { STARTUP_SQL } = require('./schema');

const app = express();
const port = parseInt(process.env.PORT || '3001', 10);   // Render sets PORT
const pool = createPool();
let readPool = readOnly.createReadPool();   // only for AI-written SQL. Made at start-up when not given (readOnly.autoSetup)
// A path must match exactly, so a gate cannot be passed by writing /API/... or adding a slash
app.set('case sensitive routing', true);
app.set('strict routing', true);

// Order matters: headers first; the sign-in and import password gates go before the body parser, so a refused
// request never has its body read.
app.use(securityHeaders());
const signIn = auth.setup(app, () => pool);   // gate, /login, /api/auth/*
app.use(passwordGate());
app.use(jsonParser());

dbRoutes.register(app, pool);
importRoutes.register(app, pool);
syntheticRoutes.register(app);
llm.register(app);
customRoutes.register(app, () => readPool);

app.use(express.static(path.join(__dirname, 'public')));

// Errors (bad JSON, body too large) answer as JSON without a stack trace
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error('Request error:', err.message);
  res.status(status).json({ success: false, error: status === 413 ? 'Request is too large.' : status >= 500 ? 'Server error.' : 'Bad request.' });
});

async function start() {
  console.log(`Database config: ${describeTarget()}`);
  // The app still starts without a database, so the page can show "not connected"
  // Creates the users and sessions tables and the first admin (ADMIN_EMAIL, ADMIN_PASSWORD)
  try { await signIn.ready(); console.log('Database connected.'); }
  catch (err) { console.error('Sign-in set-up failed (fix this and restart):', err.message || err.code); }
  try { await pool.query(STARTUP_SQL); console.log('Database schema ready.'); }
  catch (err) { console.error('Schema set-up failed:', err.message || err.code); }
  // AI settings kept in the database (creates app_settings; must exist before the lock below)
  console.log('AI settings storage: ' + await llm.load(pool));
  // No DATABASE_READONLY_URL: create the SELECT-only role through this connection (must run before the lock below)
  if (!readPool) readPool = await readOnly.autoSetup(pool);
  // Close the private tables to the read-only role, then report whether that connection is safe to use
  try {
    await pool.query(readOnly.LOCK_SQL);
    if (readPool) { await readOnly.verifyReadOnly(readPool); console.log('Read-only connection verified.'); }
  } catch (err) { console.error('Read-only check failed:', err.message || err.code); }
  const host = listenHost();
  app.listen(port, host, err => {
    if (err) { console.error('Could not start:', err.message); process.exit(1); }
    console.log(`CIO Lite running at http://${host}:${port}`);
  });
}

if (require.main === module) start();

module.exports = { app, pool, get readPool() { return readPool; }, start };
