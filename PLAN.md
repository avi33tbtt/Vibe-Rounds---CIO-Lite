# CIO Lite: Plan

## Goal
Copy four parts of [VibeRounds-Clinical-Analytics-App](https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App) into this repo:

1. Login
2. Header (database connection status, signed-in user, Sign out)
3. Database tab
4. Import data tab

Source commit: `2bfb7f3`. All line numbers below refer to that commit.

## Stack (same as source)
Node 18+, Express 5, PostgreSQL (`pg`), `dotenv`, plain HTML/CSS/JS with no build step.

## Source map
| Part | Source | What to take |
|---|---|---|
| Server basics | `server.js`, `db-ssl.js`, `http-headers.js`, `http-limits.js` | Pool setup, security headers, body limits, listen host |
| Login page | `login.html` | Whole file (rename brand to CIO Lite) |
| Auth | `security.js` (auth section, about lines 185-520) | users and sessions tables, scrypt hashes, cookie, throttle, `/api/auth/*`, first admin from env |
| Header | `index.html` line 1476 onward, script near line 9700 | Connection pill, email, Sign out |
| Database tab | `index.html` `#tab1`, button handlers near line 4060; `server.js` `/api/hello`, `/api/db-info`, `/api/init-schema`, `SCHEMA_SQL`, `STARTUP_SQL` | Initialize, test query, connection details, connected card |
| Import tab: UI | `index.html` `#tab4` (lines 3731-3850) | Consent notice, file picker, progress, results, explorer |
| Import tab: script | `index.html` about lines 4153-5200 | File reading, `processFhirData`, results, explorer, `importFhirData` |
| Import password | `index.html` script near line 2105; `server.js` gate near line 66 | Header `X-Import-Password` |
| Import API | `server.js` `/api/import-fhir` (lines 588-1031), `insurance-rows.js` | Per-batch tables and upserts |

## Files to build here
```
server.js        app wiring and start-up
db.js            pool and SSL
http.js          security headers, body limits, listen host
auth.js          users, sessions, gate, /api/auth/*
schema.js        SCHEMA_SQL, STARTUP_SQL, insurance tables
routes-db.js     hello, db-info, init-schema
routes-import.js import password gate, import-fhir
public/          login.html, index.html, styles.css, app.js, database.js,
                 import-read.js, import-results.js, explorer.js, import-send.js
```
The source keeps most of this in two very large files. Splitting them keeps each task small.

## Left out of Lite
Audit log, the analytics catalog, cohorts, dashboard, research, patterns, reference ranges, marketplace, case-file check, EHR connector, terminology loading, FHIR connector token, saved sessions, read-only database role.

Things the source code touches that must be removed while copying: `audit` calls (pass `null`), `sanitizeBatchId` and reserved-batch helpers (copy only what import needs), case-file and marketplace markup.

## Analytics tab (added after the first four parts)
Only these four, from the same source commit:

| Part | Source | Notes |
|---|---|---|
| Generate synthetic data | `synthetic.js`, `synthetic-insurance.js`, terminology block of `knowledge.js`, `/api/synthetic/generate` | ABDM format and disease modules left out |
| Connect to a FHIR server | `knowledge.js` `fhirConnect`, its `index.html` section | Keep the host checks; needs the import password |
| AI settings | `index.html` around line 2934 and 7558, its routes | OpenRouter key stays on the server or in the request, never in the database (held in server memory, `.env` fallback) |
| Custom analytics in plain English | `analytics.js` custom analytic section, `index.html` around lines 3042 and 8448 | Runs AI-written SQL: must keep the SQL guard and the read-only database connection |

## Settings (`.env`)
`PORT`, `DATABASE_URL` or `DB_USER` / `DB_HOST` / `DB_NAME` / `DB_PASSWORD` / `DB_PORT`, `DB_SSL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters), `IMPORT_PASSWORD`, `SESSION_HOURS`, `HOST`, `COHORT_ALLOWED_HOSTS`, `IMPORT_MAX_BYTES`.

## Data rule
Only consented, de-identified, ethically approved data, or synthetic data. The source app is a prototype, not for clinical use; the same applies here.
