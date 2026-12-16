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
Audit log, the analytics catalog, dashboard, research, patterns, marketplace, case-file check, EHR connector, terminology loading, FHIR connector token, saved sessions, read-only database role.

Things the source code touches that must be removed while copying: `audit` calls (pass `null`), `sanitizeBatchId` and reserved-batch helpers (copy only what import needs), case-file and marketplace markup.

## Analytics tab (added after the first four parts)
Only these four, from the same source commit:

| Part | Source | Notes |
|---|---|---|
| Generate synthetic data | `synthetic.js`, `synthetic-insurance.js`, terminology block of `knowledge.js`, `/api/synthetic/generate` | ABDM format and disease modules left out |
| Connect to a FHIR server | `knowledge.js` `fhirConnect`, its `index.html` section | Keep the host checks; needs the import password |
| AI settings | `index.html` around line 2934 and 7558, its routes | OpenRouter key stays on the server or in the request, never in the database (held in server memory, `.env` fallback) |
| Custom analytics in plain English | `analytics.js` custom analytic section, `index.html` around lines 3042 and 8448 | Runs AI-written SQL: must keep the SQL guard and the read-only database connection |

## More Analytics sections and features (added 2026-12-16)
Source commit for this section: `433ff95` (the line numbers above still refer to `2bfb7f3`). Line ranges below are starting points; read around them before copying.

| Part | Source | What to take | Fit to Lite |
|---|---|---|---|
| Population / batch | `index.html` about 2212-2245, 6906-7127; `server.js` `/api/db-overview`, `DELETE /api/batches/:batchId`, `DELETE /api/batch-groups/:baseName` (1215-1300), `population-details` (1473-1562); `population.js` | Batch and batch-group picker, population details, use full population, delete | One picker for the whole Analytics tab. No cohorts. Delete is administrator only and needs the import password |
| Patient data explorer | `evidence.js` `patientExplorer` (1707-1935); `index.html` `#anExplorer` about 2279-2836 | `/api/explorer/patients`, `/api/explorer/patient`, search, record tabs, timeline, labs, download | Reads imported batches in the database (not the Import tab's file explorer in `public/explorer.js`). Case and cohort buttons left out |
| Drill-down mode | `analytics.js` `drilldownSql`, `drilldownMatch` (407-456), custom run (562-586); `index.html` about 8576-8652 | Toggle, case IDs behind each group count, copy, open a case in the explorer | Plain-English runs only (Lite has no catalog). IDs only, capped, with a truncated flag; IDs are never sent to the model |
| Code enrichment | `knowledge.js` candidates (from 2105); `evidence.js` `enrichPropose`, `enrichReview` (1937-2414); `analytics.js` text keys (2839-2870), coverage (4116 on); `index.html` `#anEnrich` (from 2837) and the panel script (11321-11497) | `code_enrichment` table, coverage, candidates, AI proposals, approve / edit / reject, bulk approve, reviewer vs AI agreement | The model gets the text string and candidate codes only. The table must be readable by the read-only role |
| V3 / V5 modes | `analytics.js` `normalizeEnrich`, enrichment join (3783-3843), custom query use (about 553); mode rules for `v3`, `v5` | V3 = V2 plus approved enrichment codes, V5 = V4 plus approved enrichment codes, domain choice, compare V2/V3 and V4/V5 | Plain-English only. Join goes in `custom-views.js`; source codes always win. Needs Code enrichment first |

### New features (not in the source)
- **Save chat** (Ask in plain English): name and save the current conversation (mode, messages, proposed queries), then list, open (to read or continue) and delete. Kept in the database, private to each user, closed to the read-only role, the same pattern as `saved_queries`. Chat text only, never result rows. The server's chat limits still apply when a saved chat is continued.
- **Download CSV**: a button on every table in the Output section, including tables added later (drill-down, comparison). Built in the browser from the rows already shown; quoted properly, UTF-8, and cells starting with `=`, `+`, `-` or `@` are neutralised so spreadsheets do not run them (plain numbers stay numbers).

## Reference ranges tab (added 2026-12-17)
Copy the source's Reference ranges tab: the normal ranges used to flag lab results as low, normal or high. Source commit `433ff95`. Line numbers are starting points; read around them.

| Part | Source | What to take | Fit to Lite |
|---|---|---|---|
| Rules and demo defaults | `lab-ranges.js` (whole file, about 410 lines), `lab-ranges.test.js`, `lab-ranges-d.test.js` | Ranges by unit, sex and age, demo defaults (not clinician reviewed), unit conversion, CSV rules | Self-test with `--selftest`, like the other modules |
| Storage | `server.js` `concept_overrides` (about line 350), `app_settings` | Lab limit rows; switches `lab_ranges_use_demo`, `lab_ranges_convert` | Lab limits only (no risky pair, chronic or first line kinds). Both tables stay closed to the read-only role |
| Routes | `evidence.js` overrides section (from about line 1164) | `/api/lab-ranges`, `.../settings`, `.../export.csv`, `.../import`, `/api/lab-units`, `/api/overrides` (add, delete) | No audit log. Changes are for administrators; anyone signed in can read |
| Tab | `index.html` `#tab12` (about 3895-3936) and its script (about 11763-11935) | List, add / edit / delete, reset to default, switches, CSV download, preview and import | New tab, data text set with `textContent` |
| Flags | Patient explorer flag order (`evidence.js` `patientExplorer`) | Order: range set on the tab, range on the result, the result's own H / L flag, demo default, dictionary limit; a different unit is not judged | Lite's patient explorer only: the analytics catalog is left out |

## Cohorts (added 2026-12-17)
Copy the source's "Create a cohort" and "Existing cohorts" sections. A cohort is a saved subset of one population (a batch or a batch group), described by a SQL WHERE clause on the patients. One cohort is active at a time and limits what the Analytics tab shows. Source commit `433ff95`. Line numbers are starting points; read around them. This replaces the earlier "No cohorts" notes in the tables above.

| Part | Source | What to take | Fit to Lite |
|---|---|---|---|
| Storage | `server.js` `cohorts` table (about line 322) | `id`, `name`, `description`, `criteria_sql`, `population_scope`, `is_active`, timestamps | Closed to the read-only role and the SQL guard. Add `created_by` (signed-in user) |
| Criteria check | `security.js` `sqlGuard.prepareCriteria`; `cohort-store.js` | Comments removed, one WHERE clause only, no write words, no private tables; the comment-free text is what is stored | Copy with a self-test. The criteria run only on the read-only connection |
| Routes | `server.js` `/api/cohorts` (1032-1180) | List, get, create (becomes the active one), edit, delete, activate, deactivate, rebind | A cohort belongs to one existing population for its whole life; an orphan (population deleted) cannot be activated until rebound. No audit log. Any signed-in administrator |
| Scope | `analytics.js` scope with cohort (`cohortId`); `population.js` | The active cohort narrows the patients in `buildScope` | One place (`custom-views.js` `buildScope`) so Ask in plain English, drill-down, Patient data explorer, Code enrichment and Population details all follow it. The scope shown in Output names the cohort |
| Create a cohort | `index.html` `Create a cohort` (about 2244-2266) and script (about 5689-5760) | Name, description, criteria box, Create Custom Cohort, Refresh List | Population comes from the Population / batch picker. "Build Code Query" is left out |
| Existing cohorts | `index.html` `Existing Cohorts` and `activeCohortBar` (about 2267-2271) and script (about 5761-5850, 6989-7130) | Active cohort bar, table with patient count, activate, deactivate, rebind, delete | Text set with `textContent`. "Measures a cohort can feed" is left out (needs the catalog) |

## Analytics tab order (added 2026-12-17)
Sections on the Analytics tab, top to bottom: **AI settings, Generate synthetic data, Population / batch, Create a cohort, Existing cohorts, Patient data explorer, Code enrichment (V3 / V5), Saved chats, Saved queries, Ask in plain English, Output.** Only the order changes; nothing inside a section changes. The two cohort sections take their place when they are built (task UI01 does the existing sections now; the cohort tasks insert theirs at the right spot).

## Settings (`.env`)
`PORT`, `DATABASE_URL` or `DB_USER` / `DB_HOST` / `DB_NAME` / `DB_PASSWORD` / `DB_PORT`, `DB_SSL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters), `IMPORT_PASSWORD`, `SESSION_HOURS`, `HOST`, `COHORT_ALLOWED_HOSTS`, `IMPORT_MAX_BYTES`.

## Data rule
Only consented, de-identified, ethically approved data, or synthetic data. The source app is a prototype, not for clinical use; the same applies here.
