'use strict';
require('dotenv').config({ quiet: true });
const path = require('path');
const express = require('express');
const { createPool, describeTarget } = require('./db');
const { securityHeaders, jsonParser, listenHost } = require('./http');

const app = express();
const port = parseInt(process.env.PORT || '3001', 10);   // Render sets PORT
const pool = createPool();

// Order matters: headers first; the sign-in and import password gates go before the body parser, so a refused
// request never has its body read.
app.use(securityHeaders());
// (T03) sign-in gate   (T06a) import password gate
app.use(jsonParser());

// (T03, T05, T06) API routes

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
  try { await pool.query('SELECT 1'); console.log('Database connected.'); }
  catch (err) { console.error('Database not reachable:', err.message || err.code); }
  const host = listenHost();
  app.listen(port, host, err => {
    if (err) { console.error('Could not start:', err.message); process.exit(1); }
    console.log(`CIO Lite running at http://${host}:${port}`);
  });
}

if (require.main === module) start();

module.exports = { app, pool, start };
