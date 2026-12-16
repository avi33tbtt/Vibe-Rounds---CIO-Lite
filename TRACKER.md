# CIO Lite: Task Tracker

Plan: [PLAN.md](PLAN.md) · Finished tasks: [ARCHIVE.md](ARCHIVE.md)

## How "do next" works
1. Do **only** the first unticked task below.
2. Copy code from the source repo (commit `2bfb7f3`); extract by line range instead of retyping.
3. Check it (`node --check`, and a quick run where possible).
4. Move the task line to `ARCHIVE.md` with the date.
5. Commit as `<ID>: <title>` and push.

## Sizes
S = one short session. Anything M or larger is already split into S chunks (`a`, `b`, `c`). If a chunk turns out bigger, split it here first.

## Tasks

### Setup
- [ ] T01 (S) `package.json`, `.gitignore`, `.env.example`, README stub

### Server base (M, split)
- [ ] T02a (S) `db.js` and `http.js`: pool, SSL, security headers, body limits, listen host
- [ ] T02b (S) `server.js`: wiring, static `public/`, start-up

### Login (L, split)
- [ ] T03a (S) `auth.js`: password hashing, cookies, throttle, users and sessions store
- [ ] T03b (S) `auth.js`: gate, `/api/auth/login`, `logout`, `me`, `change-password`
- [ ] T03c (S) First admin from env, wire into `server.js`, `public/login.html`

### Header (M, split)
- [ ] T04a (S) `public/index.html` shell and `styles.css`: header, Database and Import data tabs, tab switching
- [ ] T04b (S) `app.js`: connection pill, signed-in email, Sign out

### Database tab (L, split)
- [ ] T05a (S) `schema.js`: copy schema and startup SQL (only tables needed here)
- [ ] T05b (S) `routes-db.js`: `hello`, `db-info`, `init-schema`, run startup SQL
- [ ] T05c (S) Database tab markup and `database.js`: buttons, connected card

### Import API (L, split)
- [ ] T06a (S) `routes-import.js`: import password gate and `data:import` permission
- [ ] T06b (S) `/api/import-fhir`: request checks, batch ID, per-batch table creation
- [ ] T06c (S) `/api/import-fhir`: patient, encounter, observation, diagnosis rows
- [ ] T06d (S) `/api/import-fhir`: procedure, immunization, medication, allergy rows
- [ ] T06e (S) `/api/import-fhir`: coverage and EOB (`insurance-rows.js`), commit, response counts

### Import tab (L, split)
- [ ] T07a (S) Markup: consent notice, file picker, progress, results area
- [ ] T07b (S) `import-read.js`: read JSON, NDJSON, CSV; `processFhirData`
- [ ] T07c (S) `import-results.js`: results, paging, download
- [ ] T07d (S) `explorer.js`: toolbar, patients, conditions, observations, medications
- [ ] T07e (S) `explorer.js`: encounters, procedures, allergies, timeline, patient detail
- [ ] T07f (S) `import-send.js`: password prompt, chunked send to database

### Finish
- [ ] T08 (S) End-to-end run with a small synthetic bundle: login, initialize, import
- [ ] T09 (S) README: local run and deploy settings
