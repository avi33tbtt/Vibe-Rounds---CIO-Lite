# CIO Lite: Done Tasks

Tasks move here from [TRACKER.md](TRACKER.md) when finished.

| Date | ID | Task | Commit / notes |
|---|---|---|---|
| 2026-12-16 | T01 | `package.json`, `.gitignore`, `.env.example`, README stub | commit `T01` |
| 2026-12-16 | T02a | `db.js` and `http.js`: pool, SSL, security headers, body limits, listen host | commit `T02a` |
| 2026-12-16 | T02b | `server.js`: wiring, static `public/`, start-up | commit `T02b` |
| 2026-12-16 | T03a | `auth.js`: password hashing, cookies, throttle, users and sessions store | commit `T03a` |
| 2026-12-16 | T03b | `auth.js`: gate, `/api/auth/login`, `logout`, `me`, `change-password` | commit `T03b`; gate is fail-closed and ignores path case and trailing slash |
| 2026-12-16 | T03c | First admin from env, wire into `server.js`, `public/login.html`, strict path matching | commit `T03c`; tested on PostgreSQL 16 |
| 2026-12-16 | T04a | `public/index.html` shell and `styles.css`: header, Database and Import data tabs, tab switching | commit `T04a` |
| 2026-12-16 | T04b | `app.js`: connection pill, signed-in email, Sign out (also added `/api/db-info` in `routes-db.js`) | commit `T04b`; browser-tested with PostgreSQL 16 |
| 2026-12-16 | T05a | `schema.js`: schema and startup SQL (FHIR, insurance and messages tables) | commit `T05a`; run twice on PostgreSQL 16 |
| 2026-12-16 | T05b | `routes-db.js`: `hello`, `init-schema`, run startup SQL | commit `T05b` |
| 2026-12-16 | T05c | Database tab markup and `database.js`: buttons, connected card | commit `T05c`; browser-tested with PostgreSQL 16 |
| 2026-12-16 | T06a | `routes-import.js`: import password gate, browser password prompt (`data:import` permission was done in T03b) | commit `T06a`; browser-tested |
| 2026-12-16 | T06b | `/api/import-fhir`: request checks, batch ID, per-batch table creation | commit `T06b`; tested on PostgreSQL 16; batch name limited to 30 characters |
| 2026-12-16 | T06c | `/api/import-fhir`: patient, encounter, observation, diagnosis rows | commit `T06c`; tested on PostgreSQL 16 |
| 2026-12-16 | T06d | `/api/import-fhir`: procedure, immunization, medication, allergy rows | commit `T06d`; tested; urn:uuid allergy patient references are now stripped like the others |
| 2026-12-16 | T06e | `/api/import-fhir`: coverage and EOB (`insurance-rows.js`), commit, response counts | commit `T06e`; tested on PostgreSQL 16 |
| 2026-12-16 | T07a | Markup: consent notice, file picker, progress, results area | commit `T07a`; case-file and marketplace blocks left out |
| 2026-12-16 | T07b | `import-read.js`: read JSON, NDJSON, CSV; `processFhirData` | commit `T07b`; file names escaped |
| 2026-12-16 | T07c | `import-results.js`: results, paging, download | commit `T07c`; all file values escaped |
| 2026-12-16 | T07d | `explorer.js`: toolbar, patients, conditions, observations, medications | commit `T07d`; inline click handlers replaced |
| 2026-12-16 | T07e | `explorer.js`: encounters, procedures, allergies, timeline, patient detail | commit `T07e`; gender escaped in timeline |
| 2026-12-16 | T07f | `import-send.js`: chunked send to database | commit `T07f`; cohort button left out; stops if the import password is refused |
| 2026-12-16 | T08 | End-to-end run with a small synthetic bundle: login, initialize, import | commit `T08`; login, initialize, import on PostgreSQL 16; fixed urn:uuid patient links in the explorer and the timeline filter |
| 2026-12-16 | T09 | README: local run and deploy settings | commit `T09`; all tracker tasks done |
| 2026-12-16 | A01a | `synthetic.js`, `synthetic-insurance.js`, `terminology.js`, `routes-synthetic.js`: `/api/synthetic/generate` | commit `A01a`; output identical to source for 7 option sets; ABDM format and disease modules left out |
| 2026-12-16 | A01b | Analytics tab with synthetic data form (`public/analytics.js`): download, or import as a batch | commit `A01b`; browser-tested on PostgreSQL 16; imports in 5000-entry chunks |
| 2026-12-16 | A04 | AI settings: `llm.js` routes, `public/ai-settings.js` | commit `A04`; key kept in memory, not in the database; saving and testing are administrator only |
| 2026-12-16 | A05a | `sql-guard.js`, `readonly.js`, `db-readonly.sql` | commit `A05a`; tested on PostgreSQL 16; no fallback to the read/write connection; fixed two guard bypasses found in the source |
| 2026-12-16 | A05b | `routes-custom.js`, `custom-views.js`: batch list, draft and run, V1 / V2 / V4 | commit `A05b`; tested on PostgreSQL 16 with a stand-in AI reply; scope is one batch or all batches |
| 2026-12-16 | A05c | Plain-English UI (`public/custom.js`): batch and mode pickers, editable SQL, table, bar chart | commit `A05c`; browser-tested on PostgreSQL 16 with a stand-in AI reply |
| 2026-12-16 | A05d | Split into A05d-a, b, c; saved sessions (A05e) and AI next steps / insights (A05f) moved to Later | tracker only |
| 2026-12-16 | A05d-a | Output section (`public/output.js`): each plain-English run kept as a card with table and chart, newest on top, empty note, count | commit `A05d-a`; DOM-tested with jsdom; all text set with textContent |
| 2026-12-16 | A05d-b | Output section: Hide all charts / tables, per-run hide and Remove, Clear output | commit `A05d-b`; DOM-tested with jsdom; new runs follow the "all" switches |
| 2026-12-16 | R01 | `render.yaml` Blueprint: database, web service, `ADMIN_EMAIL`; passwords asked for in Render, not stored | commit `A05d-b` |
| 2026-12-16 | A05d-c | Output section: Download output JSON, Upload output JSON | commit `A05d-c`; round trip tested with jsdom; file checked before drawing, 50 MB and 500-run limits, bad runs skipped; A05d complete |
| 2026-12-16 | A06a | Chat route `/api/analytics/custom/chat` (`routes-custom.js`): `query` and `plan` intents, conversation checks, one repair, bad proposals dropped | commit `A06`; tested with a stand-in AI reply (good, repaired, dropped, 7 validation cases) |
| 2026-12-16 | A06b | Chat UI in the Ask panel (`public/custom.js`): Run query / Help me plan switch, chat log, Use this query, New chat, Enter to send | commit `A06`; jsdom-tested; failed turns are not kept; replies shown as text only. Requested by the owner: Lite had only the one-shot Draft query |
| 2026-12-16 | A07 | AI settings kept in the database (`llm.js`, `app_settings`): AES-256-GCM with `SETTINGS_SECRET` or `ADMIN_PASSWORD`; loaded at start-up; page shows when not kept | commit `A07`; tested on PostgreSQL 16: save, restart, still there; no plaintext in the table; wrong secret starts clean; read-only role locked out of the table. Requested by the owner (replaces the memory-only rule of A04) |
| 2026-12-16 | A08 | Read-only role created automatically at start-up when `DATABASE_READONLY_URL` is not set (`readonly.js` `autoSetup`) | commit `A08`; tested on PostgreSQL 16 with a non-superuser that can create roles: role created, restart safe, query ran, role cannot write or read users / app_settings; without the right, the app starts and logs why. Reported by the owner on Render |
| 2026-12-16 | A09 | A `DATABASE_READONLY_URL` that logs in as the owner (or is otherwise not read-only) is ignored and the automatic role is used | commit `A09`; tested on PostgreSQL 16: owner URL and a superuser URL both fall back and the query runs. Reported by the owner on Render |
| 2026-12-16 | A10 | Output shows the query behind each result with a copy icon and Save query; Save query button in the editor; Saved queries list (load, copy, delete): `routes-saved.js`, `public/saved.js`; query text kept in the output JSON | commit `A10`; tested on PostgreSQL 16 (own rows only, duplicates kept once, bad query refused, table closed to the read-only role and the SQL guard) and in jsdom. Requested by the owner |
| 2026-12-16 | O01 | Output section: Download CSV under every output table (`public/output.js`); formula cells neutralised | commit `O01`; browser-tested in Chromium: file contents and name, hidden with its table, uploaded runs |
| 2026-12-16 | O02a | Save chat: `saved_chats` table and routes (`routes-chats.js`: list, open, save or replace, delete); closed to the read-only role and the SQL guard | commit `O02a`; tested on PostgreSQL: own chats only, extra fields dropped, table closed to the read-only role |
| 2026-12-16 | O02b | Save chat UI in Ask in plain English: chat name, Save chat (new or replace when continued), Saved chats list (open to read or continue, delete): `public/chats.js`, `public/custom.js` | commit `O02b`; syntax-checked only (`node --check`); not yet run in a browser or against PostgreSQL |
| 2026-12-16 | P01a | Population routes: `GET /api/population/overview` (batches, batch groups, record counts) and `GET /api/population/details?population=` (patients, gender, age, record counts, top codes); `routes-population.js`, `population.js` (copied from source `433ff95`) | commit `P01a`; tested on PostgreSQL 16: group and batch scoping, same patient in two batches counted once, invalid or unknown names refused. Run through the read-only connection; not yet called over HTTP with sign-in |
| 2026-12-16 | P01b | Population / batch section on the Analytics tab (`public/population.js`): pick a batch or batch group, view details, use full population; Ask in plain English follows it (`custom-views.js`) | commit `P01b`; tested on PostgreSQL 16 over HTTP with sign-in (all, group, one batch, unknown names refused) and in jsdom |
| 2026-12-16 | P01c | Delete a batch or batch group: `DELETE /api/batches/:name`, `DELETE /api/batch-groups/:name` (administrator and import password), button in Population / batch | commit `P01c`; tested on PostgreSQL 16 over HTTP (refusals, batch, group) and the button in jsdom; not run in a real browser |
| 2026-12-16 | E01a | Explorer routes: `GET /api/explorer/patients` (search by id / name, concept, gender, age, sort, paging) and `GET /api/explorer/patient` (conditions, medications, labs with flags, procedures, encounters, allergies, immunizations, raw resource); `routes-explorer.js`, copied from source `433ff95` without cohorts or the Case app link | commit `E01a`; tested on PostgreSQL 16 over HTTP with sign-in (3 batches: all, group, one batch, filters, paging, `%` matched literally, bad input refused, 401 without sign-in) and `node routes-explorer.js --selftest`. Run through the read-only connection; the UI is E01b |
| 2026-12-17 | E01b | Patient data explorer UI (`public/patients.js`): search, filters, sort, paging, open a record; tabs Overview, Conditions, Medications, Labs / vitals, Procedures, Encounters, Allergies & vaccines, Raw FHIR; follows the Population / batch picker | commit `E01b`; browser-tested in Chromium on PostgreSQL 16 with two synthetic batches. Timeline, lab trends and download are E01c |
| 2026-12-17 | E01c | Patient explorer: Timeline tab (active first or time order), lab trend charts per test and unit, Download JSON for the open record (`public/patients.js`); explorer complete | commit `E01c`; browser-tested in Chromium on PostgreSQL 16 with synthetic data, including the downloaded file |
