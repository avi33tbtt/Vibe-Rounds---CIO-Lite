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
const savedRoutes = require('./routes-saved');
const chatRoutes = require('./routes-chats');
const populationRoutes = require('./routes-population');
const explorerRoutes = require('./routes-explorer');
const cohortRoutes = require('./routes-cohorts');
const cohortStore = require('./cohort-store');
const templateRoutes = require('./routes-templates');
const myTemplateRoutes = require('./routes-my-templates');
const sessionRoutes = require('./routes-sessions');
const insightsRoutes = require('./routes-insights');
const nextStepsRoutes = require('./routes-next-steps');
const fhirConnect = require('./fhir-connect');
const researchRoutes = require('./routes-research');
const contextRoutes = require('./routes-context');
const enrichmentRoutes = require('./routes-enrichment');
const rangeRoutes = require('./routes-ranges');
const importRoutes = require('./routes-import');
const vizRoutes = require('./routes-viz');
const vendorRoutes = require('./routes-vendor');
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
fhirConnect.register(app, { port, host: listenHost() });
llm.register(app);
customRoutes.register(app, () => readPool);
populationRoutes.register(app, () => readPool, pool);
explorerRoutes.register(app, () => readPool);
enrichmentRoutes.register(app, () => readPool, pool);
rangeRoutes.register(app, pool, () => readPool);
savedRoutes.register(app, pool);
cohortRoutes.register(app, () => readPool, pool);
chatRoutes.register(app, pool);
templateRoutes.register(app, () => readPool, pool);
myTemplateRoutes.register(app, pool);
sessionRoutes.register(app, pool);
insightsRoutes.register(app);
nextStepsRoutes.register(app, () => readPool, pool);
researchRoutes.register(app, () => readPool, pool);
contextRoutes.register(app, () => readPool, pool);

vizRoutes.register(app, () => readPool, pool);
vendorRoutes.register(app);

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
  try { await pool.query(savedRoutes.TABLE_SQL); } catch (err) { console.error('Saved-queries table set-up failed:', err.message || err.code); }
  try { await pool.query(chatRoutes.TABLE_SQL); } catch (err) { console.error('Saved-chats table set-up failed:', err.message || err.code); }
  try { await pool.query(cohortStore.TABLE_SQL); } catch (err) { console.error('Cohorts table set-up failed:', err.message || err.code); }
  try { await pool.query(myTemplateRoutes.TABLE_SQL); } catch (err) { console.error('Templates table set-up failed:', err.message || err.code); }
  try { await pool.query(sessionRoutes.TABLE_SQL); } catch (err) { console.error('Sessions table set-up failed:', err.message || err.code); }
  // AI settings kept in the database (creates app_settings; must exist before the lock below)
  console.log('AI settings storage: ' + await llm.load(pool));
  // No usable DATABASE_READONLY_URL: create the SELECT-only role through this connection (must run before the lock below).
  // A URL that logs in as the owner (the same user as DATABASE_URL) can write, so it is ignored.
  let handMade = !!readPool;
  const useAutomaticRole = async why => {
    console.error(why);
    if (readPool) await readPool.end().catch(() => {});
    readPool = await readOnly.autoSetup(pool, process.env, true);
    handMade = false;
  };
  if (readPool && readOnly.sameLogin()) await useAutomaticRole('DATABASE_READONLY_URL uses the same database user as DATABASE_URL, which can write: ignoring it. Remove it from the settings.');
  else if (!readPool) readPool = await readOnly.autoSetup(pool);
  // Close the private tables to the read-only role, then report whether that connection is safe to use
  const lockAndVerify = async () => {
    await pool.query(readOnly.LOCK_SQL);
    if (readPool) { await readOnly.verifyReadOnly(readPool); console.log('Read-only connection verified.'); }
  };
  try { await lockAndVerify(); }
  catch (err) {
    console.error('Read-only check failed:', err.message || err.code);
    if (handMade) {   // the URL that was given is not read-only: fall back to the automatic role
      await useAutomaticRole('The DATABASE_READONLY_URL that was given is not read-only: trying the automatic role instead.');
      try { await lockAndVerify(); } catch (err2) { console.error('Read-only check failed:', err2.message || err2.code); }
    }
  }
  const host = listenHost();
  app.listen(port, host, err => {
    if (err) { console.error('Could not start:', err.message); process.exit(1); }
    console.log(`Vibe Rounds - CIO Lite running at http://${host}:${port}`);
  });
}

if (require.main === module) start();

module.exports = { app, pool, get readPool() { return readPool; }, start };
