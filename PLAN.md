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

### Changes made when built (2026-12-17); these replace the table above where they differ
- Every batch and every batch group of two or more has a full cohort, `<name>-cohort-full`. It cannot be edited or deleted.
- Deleting a population deletes its cohorts, so there are no orphan cohorts and no rebind.
- The criteria are a condition on the patients, or a `SELECT` that returns `patient_id`, over the views (not the raw tables). They are not affected by the V1-V5 method, so a cohort holds the same patients under each.
- One cohort is active for the whole server (all users), always, while any cohort exists; deactivating or deleting it activates the full cohort of its population. Its population wins over the picker. Creating a cohort activates it. Only administrators change cohorts.

## Analytics tab order (added 2026-12-17)
Sections on the Analytics tab, top to bottom: **AI settings, Generate synthetic data, Connect to a FHIR server, Population / batch, Create a cohort, Existing cohorts, Patient data explorer, Code enrichment (V3 / V5), Saved chats, Saved queries, Analytics templates, Context suggestions, Ask in plain English, Research orchestrator, Output.** Only the order changes; nothing inside a section changes. The two cohort sections take their place when they are built (task UI01 does the existing sections now; the cohort tasks insert theirs at the right spot).

## Settings (`.env`)
`PORT`, `DATABASE_URL` or `DB_USER` / `DB_HOST` / `DB_NAME` / `DB_PASSWORD` / `DB_PORT`, `DB_SSL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12+ characters), `IMPORT_PASSWORD`, `SESSION_HOURS`, `HOST`, `COHORT_ALLOWED_HOSTS`, `IMPORT_MAX_BYTES`.

## Data rule
Only consented, de-identified, ethically approved data, or synthetic data. The source app is a prototype, not for clinical use; the same applies here.

## Analytics templates (added 2026-12-17)
Choose a ready-made question, set its values from the loaded data, see the English question and the SQL change together, and run it. It is **added next to** Ask in plain English, which does not change. No AI model is used.

Source: [docs/ANALYTICS_TEMPLATES_BLUEPRINT.md](docs/ANALYTICS_TEMPLATES_BLUEPRINT.md) ("blueprint"). This section says how to build it on the code as it is now; where the two differ, this section wins. It is new code, not a copy from the source repo.

### What the code does today that shapes the design
| Fact | Where | What the templates do |
|---|---|---|
| `rx`, `pr`, `im` have no `code_system`; V3 / V5 add the approved system only to `dx`, `ob` (and `al` JSON) | `custom-views.js` | Add `code_system` to `rx`, `pr`, `im` (from the record's JSON, or the approved code). `al` keeps reading its JSON coding |
| Views carry no resource id; the same record imported into two batches of a group appears twice in every view except `p` | `custom-views.js` | Patient counts use `count(DISTINCT patient_id)`. Record-level counts and statistics first de-duplicate on `j->>'id'` + `patient_id` |
| V1 / V2 refuse event dates | `sql-guard.js` | Each template declares its mode: V2, or V4 when a date is used. With enrichment, V3 / V5 |
| Run takes SQL text only; drill-down runs its companion query without values | `routes-custom.js` | One shared run function that takes `values`, used by both routes |
| Drill-down needs one top-level `SELECT` with a plain `count(...)` and a `patient_id` in its `FROM` | `sql-guard.js` | The compiler writes counts in that shape; statistics that cannot meet it say why drill-down is off |
| Output offers Save query and copy on any run that has SQL; a saved `$1` query could never run again | `output.js`, `routes-saved.js` | Template runs keep the specification and values; no Save query on them (they are saved as templates instead) |
| New tables are granted to `cio_readonly` by default | `readonly.js`, `db-readonly.sql` | `analytics_templates` goes into `PRIVATE_TABLES`, `FORBIDDEN`, `NOT_ALLOWED_TABLES` and `server.js` start-up before the lock |
| The as-of date ignores immunization and claim dates | `custom-views.js` | Kept as it is; templates on those two say so in their limitations |
| Lab ranges live in a table closed to the read-only role | `routes-ranges.js` | For abnormal results the server reads the ranges with the app connection and binds them as values |

### Decisions
- **System templates are code** (one JSON-like definition each, shipped with the app). The database table holds only a user's own saved templates. No run-history table.
- **The browser sends a specification, never SQL.** The server validates it, compiles SQL plus values, checks it with `checkQuery`, and runs it on the read-only connection. The same request shape gives the preview.
- **English and SQL come from one specification**, rendered on the server, so they cannot drift.
- Values are always `$1`, `$2`, ... Identifiers and SQL fragments come only from the definitions.
- Scope is the Analytics tab's one Population / batch picker (and the active cohort once cohorts exist). The specification records it.
- Groups under 5 patients get a small-number warning (not hidden). Missing means unknown, never negative.
- No new dependencies. Each new module has `--selftest`.

### Files
```
tpl-spec.js       specification and parameter types, validation, canonical form, hash
tpl-english.js    English question from a specification
tpl-compile.js    specification -> { sql, values, mode, drilldown }
tpl-catalog-*.js  template definitions, one file per group
tpl-options.js    what the data has: capabilities and option lists
routes-templates.js
public/templates.js
```

### API
| Method and path | Does |
|---|---|
| `GET /api/templates?batchId=` | Catalog with status per template: ready, partial, unavailable (with the reason) |
| `GET /api/templates/:id` | Definition and parameter schema |
| `GET /api/templates/options?type=&batchId=` | Allow-listed option lists (bounded, with patient counts) |
| `POST /api/templates/preview` | `{ spec }` to `{ english, sql, values, warnings, errors }`. Runs nothing |
| `POST /api/templates/run` | `{ spec, drilldown }`; same result shape as custom run, plus `english`, `spec`, `values`, `spec_hash` |
| `GET/POST/PUT/DELETE /api/my-templates` | A user's own saved templates |

### Templates and where they are built
| Blueprint no. | Template | Task |
|---|---|---|
| 1, 2, 3, 4 | Patient count, gender, age, age band by gender | T02b, T04a |
| 5, 6, 7 | Diagnosis frequency, one diagnosis, two diagnoses | T04b |
| 9, 10, 11 | Test frequency, value distribution, mean / median by group | T04c |
| 13, 14 | Test trend, tests per patient (V4) | T04d |
| 15, 16, 19 | Medication, procedure, immunization frequency | T06a |
| 17, 18, 20 | Encounters by type, time since last encounter, allergies | T06b |
| 8, 25 | Co-occurring diagnoses, cohort A vs B | T06c |
| 21, 22 | Payer distribution, claims (V2 / V4 only) | T06d |
| 23, 24 | Missingness, date coverage and resource counts | T06e |
| 12 | Abnormal results using the Reference ranges tab | T06f |

### Not in this round
Lego block builder, sharing, template import / export, AI authoring, charts beyond the Output bar chart, new clinical tables, importer changes.

## Research orchestrator (added 2026-12-17)
Ask for a number of steps; the AI model then explores the active cohort as data: at each step it picks one analysis, the server runs it, and the model reads the result and writes insights about the cohort and about groups of patients. New code, not a copy.

### How it works
- **One step** = plan (model picks a template, or writes its own query) -> run (read-only connection, same checks as every other run) -> read (model writes insights from that result). Templates are preferred; own SQL is for what no template covers.
- **The browser drives the loop**, one request per step, so the person can stop, add their own input (used from the next step on) and ask for more steps when the run ends. The server keeps nothing. At most 10 steps per request and 50 per research.
- **Privacy:** the model gets aggregated tables and concept names only, never patient ids or records. Its own SQL may not read the raw patient resource or free text, must aggregate, and any column holding a patient id is removed before the model sees it.
- **Patient insights** name result rows, not people. The case ids behind those rows (drill-down) are attached in the browser and never sent to the model.
- **Scope:** the active cohort. If it changes mid-research, the next step is refused.
- **Output:** each step is added as a run; its insights are listed in a Research panel in the Output section. **Download insights (HTML)** holds the insights only (case ids optional, off by default) and then suggests downloading the whole output.
- Own SQL runs under V4 rules (codes and dates). Nothing about the research is saved in the database; it is gone after a reload.

- **Context suggestions as guidance** (added later): the browser fetches the context suggestions once at the start (two most common diagnoses of the cohort) and sends them with every step; `research-guide.js` cleans them (usable status, format-checked codes, only catalog templates) into ready-made analyses for the planner. Their codes and units may be copied like the known values. The planner's choice is checked as before.

### Files and API
`research.js` (prompts, checks), `research-guide.js` (context suggestions as guidance), `routes-research.js` (`POST /api/ai/research/step`), `public/research.js`, `public/research-report.js`.

## Context suggestions (added 2026-12-17)
Pick a diagnosis; the AI model suggests the **contextual elements** (FHIR Observations, Conditions, MedicationRequests or Procedures, each with its standard code, for example body temperature or HbA1c) and the **contextual pathways** (ordered sets of analyses with their timing, for example 6-hourly temperature monitoring or a diabetes screening pathway) that belong to it. Clicking an element or a pathway runs the analytics on the loaded data and shows the result in Output. New code, not a copy. It is **added next to** Analytics templates and does not change them.

### Examples
| Diagnosis | Elements (FHIR resource, system, code) | Pathways (with timing) |
|---|---|---|
| Fever | Observation, LOINC 8310-5 body temperature | 6-hourly temperature monitoring |
| Pneumonia | Observation, LOINC respiratory rate, oxygen saturation, temperature; MedicationRequest, RxNorm antibiotics | Pneumonia monitoring: vitals every shift and antibiotic use after diagnosis |
| Type 2 diabetes | Observation, LOINC 4548-4 HbA1c, random blood glucose; MedicationRequest, RxNorm insulin | Diabetes screening pathway; insulin monitoring; comprehensive diabetes care (HbA1c, kidney, eye and foot checks per year) |

These are examples of what the model should return, not a stored list. Codes are checked as described below.

### Design
| Question | Decision |
|---|---|
| Who suggests? | The AI model, using the settings of AI settings (same provider, key and limits as the other AI features). Answers are interoperable: FHIR resource type, standard code systems (SNOMED CT, LOINC, RxNorm; CVX for vaccines), UCUM units, and a **temporal rule** (interval, period, or window before / after the diagnosis date) |
| What does the model get? | Only the chosen diagnosis (system, code, name), the list of built-in templates (ids and settings), and the allowed systems. **No patient data, no counts, no records** |
| What must it return? | JSON only: `elements` (resource, system, code, display, unit, why) and `pathways` (name, purpose, steps; each step = a built-in template id, settings, and a temporal rule). Nothing it returns is run as SQL |
| Checking the reply | Server-side, before anything is shown: only allowed systems; code format per system (SNOMED numeric with its check digit, LOINC with its check digit, RxNorm numeric); only built-in template ids; settings validated by the real template preview; invented or unsupported entries dropped and counted; duplicates removed. Labelled **AI-suggested, codes not verified against a terminology server** |
| Availability | Each valid suggestion is checked against the loaded data (patients with that code in the population, date coverage) and shown as ready, partial or not in this data, with the reason. A suggestion for a code the data does not hold stays visible, so the person can see what to collect |
| Interoperability | Suggestions are matched on code system + code, never on display text. Same code under another system is a different option, as in the template pickers |
| Population | The chosen diagnosis limits the patients (the "population by diagnosis" the compiler refuses today, `tpl-compile.js`), inside the active cohort. The specification records it |
| Running | An element runs a built-in template on the patients with the diagnosis. A pathway runs its steps in order through the existing template run; each step is added to Output. The browser sends a specification, never SQL |
| Safety | Read-only connection, bound values, small-group warning, drill-down where the template allows; the key never in a reply or the log |
| Saving | Suggestions are kept in the page only (like research), not in the database |
| New templates needed | `reading-interval` (time between consecutive readings of one test per patient; share within a chosen interval such as 6 hours; V4) and `diagnosis-test-coverage` (share of patients with the diagnosis who have the test within a period; V4) |

### Files and API
`context.js` (prompt, allowed systems, code checks, reply checks, self-test), `routes-context.js`, `public/context.js`; changes in `tpl-compile.js` (population by diagnosis) and `tpl-english.js`.

| Method and path | Does |
|---|---|
| `GET /api/context/diagnoses?batchId=` | Diagnoses in the data (system, code, name, patients), to pick from |
| `POST /api/ai/context/suggest` | `{ system, code, display, batchId }` to checked elements and pathways, each with status and reason, plus the number dropped |
| `POST /api/context/run` | `{ suggestion, drilldown }`; runs the step or steps through the template run and returns the runs |

### Not in this round
Checking codes against a terminology server (SNOMED hierarchy, related or child codes), editing suggestions in the browser, saving pathways, charts beyond the Output bar chart.

## Analytics round 2 (added 2026-12-17)
Gap check against [the blueprint](docs/ANALYTICS_TEMPLATES_BLUEPRINT.md): its 25 first-release templates were built, but most are counts of one thing. §10 (25 families) is much wider.

**P01, built:** diagnoses per patient, medications per patient, diagnosis by age band and gender, first recorded diagnosis over time, encounters over time, encounters per patient, test summary statistics, first-to-latest change, diagnosis to medication time, diagnosis to test time (`tpl-catalog-patterns.js`).

**Next, in this order** (one task each, see TRACKER.md):

| Task | Family | Templates |
|---|---|---|
| P02 | 13 Medications | medication trend, common medication pairs, medications by diagnosis, time on record from first to last prescription |
| P03 | 11 Multimorbidity | diagnosis pairs matrix, common combinations of three, order of two diagnoses |
| P04 | 19 Utilization | length of stay, repeat visit within N days, procedure trend, tests per encounter type |
| P05 | 20 Care quality | patients with a diagnosis overdue for a test, follow-up visit within N days, pathway step completion (funnel) |
| P06 | 15 Comparison | compare two groups on a test result, on medications and on encounters; two periods |
| P07 | 22 Data quality | duplicate records, impossible dates and values, mixed units per test, records without a patient |
| P08 | 24 Charts | line chart for trends, stacked bar for two groupings, histogram |
| P09 | 5 Logic | include / exclude conditions on any template (the specification has the fields, the compiler refuses them today) |
| Later | 10, 17, 18, 23 | event sequences, risk strata, diagnostic accuracy, hypothesis tests: need a definition of the data and clinical review first |

## Visualization templates (added 2026-12-17)
A library of ready-made charts, **added next to** Analytics templates and reusing its engine style: choose a template, set its values from the loaded data, preview, run, and get a chart. Charts are drawn with **Plotly**. Every chart carries a **Vibe Rounds** label and can be **downloaded as HTML**. New code, not a copy. No AI model is needed to run a template.

The catalogue (309 proposed templates, 19 categories; category S, nos. 271-309, was added 2026-12-18) is [docs/VISUALIZATION_TEMPLATES_BLUEPRINT.md](docs/VISUALIZATION_TEMPLATES_BLUEPRINT.md). This section says how to build it; where the two differ, this section wins. It replaces "charts beyond the Output bar chart" under "Not in this round" above, and task P08.

### Plotly
| Question | Decision |
|---|---|
| Package | `plotly.js-strict-dist-min`, exact version pinned in `package.json` (4.3.1 when planned). The strict build is used because `http.js` sends a `script-src` without `unsafe-eval`; the CSP is not loosened |
| Delivery | Served by the app from `node_modules` at `/vendor/plotly.js` (signed-in users). No CDN: the CSP allows only `'self'`, and patient-data pages should not call third parties |
| Loading | Loaded the first time a chart is drawn (several MB), so other tabs do not pay for it |
| Trace types | V01 checks that every type the families need exists in the strict build; a missing one is redrawn with another type or listed under Later |
| No native Plotly type | Network and bipartite graphs, Venn, UpSet, timelines and journey diagrams are built from `scatter`, `bar` and shapes, with layout computed in our own code. No second chart library |

### Vibe Rounds label
One function, `withBrand(figure)`, adds a layout annotation "Vibe Rounds" (bottom right, outside the plot area, with margin so it never covers data). It is part of the **figure**, not the page around it, so it is in the on-screen chart, the Plotly PNG button and the HTML download. Every chart is drawn through the one function that calls it (`CioChart.draw`); no other code calls `Plotly.newPlot`. The Output bar chart moves to the same function (V03). Multi-panel dashboards carry the label on every panel.

### Download as HTML
- Each chart has a **Download HTML** button; a dashboard also downloads as one file.
- The file is **self-contained**: Plotly (read once from `/vendor/plotly.js`), the figure, and the context are inside it. It opens offline and stays interactive (hover, zoom, legend). Size is about 5 MB.
- It shows: title, the English question, population / cohort, mode, data as-of date, date made, limitations, small-group warnings, the "not for clinical use" notice, and the Vibe Rounds label.
- **Only what the chart draws** goes into the file. No SQL, no drill-down case ids, no hidden rows.
- Data strings are escaped twice: in the embedded JSON (`<` written as `\u003c`) and in chart text, because Plotly reads some HTML tags in labels. A test uses a diagnosis name containing `</script>` and `<a href>`.
- Patient-level charts (F) identify a patient record. Their download asks for confirmation first.

### Design
| Question | Decision |
|---|---|
| Definitions | Code, one per template, in `viz-catalog-*.js`: `id`, `version`, `title`, `category`, `description`, `requires`, `params`, `source`, `family`, `mapping`, `limitations`, `example` |
| Data source | `source` is either an existing analytics template id (with fixed settings) or the template's own `sql`, compiled by `tpl-compile.js`. Both run through the same checked, read-only path. The browser sends a specification, never SQL |
| Mapping | `mapping` names result columns (x, y, series, group, value, low, high). The server returns `columns`, `rows` and `figure_spec`; the browser builds the Plotly figure |
| Renderer families | metric, cartesian, distribution, temporal, matrix, hierarchical, flow, network, statistical, composite. A new template adds a definition, not a chart implementation |
| Large data | Histograms, box plots and densities use bins and quartiles computed in SQL; raw values are not sent in bulk. Category charts show the top N and say what was left out |
| Privacy | Same rules as analytics templates: scope and active cohort, small-group warning under 5, missing means unknown |
| Availability | Each template shows ready, partial or unavailable from the loaded data (`tpl-options.js`), with the reason |
| Honesty | A template whose data or analytic does not exist is listed as unavailable and is never drawn from a stand-in |

### Files and API
```
viz-catalog-*.js      definitions, one file per category group
viz-compile.js        specification -> source run + figure_spec (self-test)
routes-viz.js         catalog, preview, run
public/viz-chart.js   CioChart: Plotly loading, families, withBrand, HTML download
public/viz.js         the "Visualization templates" section
```
| Method and path | Does |
|---|---|
| `GET /vendor/plotly.js` | The pinned Plotly file |
| `GET /api/viz/templates?batchId=` | Catalog with status per template |
| `GET /api/viz/templates/:id` | Definition and parameter schema |
| `POST /api/viz/preview` | `{ spec }` to the English question, SQL and warnings. Runs nothing |
| `POST /api/viz/run` | `{ spec }` to the run result plus `figure_spec` |

The section sits on the Analytics tab after **Analytics templates**. Results are added to **Output** like other runs, and the specification is kept with them, so saved sessions and uploaded outputs redraw the chart.

### Distribution heatmaps and cross-links (category S, added 2026-12-18)
Request: many heatmaps showing how **every diagnosis, condition, observation, lab test, medication and so on** is distributed, and for **one diagnosis all its tests, medications and so on, for one test all its diagnoses, and the same for every other kind of item**. Numbers 271-309 (39 templates), listed in [the blueprint](docs/VISUALIZATION_TEMPLATES_BLUEPRINT.md) as category S. No new chart type is needed: `heatmap`, `bar` and `bipartite` exist. Existing nos. 121, 123-125, 131 already cover diagnosis pairs and the diagnosis-to-medication, test and procedure graphs; category S adds the **heatmap view**, the other directions, and the other item kinds, so nothing here repeats them.

**What "all" means.** The most common N items of a kind (default 20, at most 40), with the rest said to be left out, because 5,000 rows do not fit a heatmap. A search box on the picker finds any item outside the top N, and the "for one item" templates work on any item. "Conditions" and "diagnoses" are the same records (FHIR Condition, view `dx`), so there is one set, with clinical status as one of the splits. Vital signs are observations; "lab tests" are observations that are not vital signs.

**A. Distribution heatmaps, nos. 271-280** (rows are items, columns are a split)
| No. | Items | Rows are the most common |
|---|---|---|
| 271 | Diagnoses and conditions | `dx` |
| 272 | Observations (all kinds) | `ob` |
| 273 | Lab tests | `ob`, laboratory only |
| 274 | Vital signs | `ob`, vital signs only |
| 275 | Medications | `rx` |
| 276 | Procedures | `pr` |
| 277 | Immunizations | `im` |
| 278 | Allergies | `al` |
| 279 | Encounter types and classes | `en` |
| 280 | Lab test result status | tests, columns below / within / above range (uses reference ranges; items with no range are listed under "not judged") |

Parameters of 271-279: `top` (default 20), `across` (age band, gender, year, month of the year, weekday for encounters; clinical status for diagnoses, medication status for medications), `measure` (patients; records; **percent of the column**, so common items do not hide rare ones; percent of the row), `order` (most common first, A-Z, by the column where the item peaks). Missing values are their own column, "unknown", never dropped. Cells under 5 patients carry the small-group warning.

**B. For one item, all of another kind, nos. 281-297** (a ranked bar; a picker chooses the item)
| Chosen item | All of these | Nos. |
|---|---|---|
| One diagnosis | tests, medications, procedures, other diagnoses, encounter types | 281-285 |
| One test | diagnoses, medications, procedures, other tests | 286-289 |
| One medication | diagnoses, tests, procedures, other medications | 290-293 |
| One procedure | diagnoses, medications, tests, other procedures | 294-297 |
Each bar shows the patients who have the chosen item **and** the related one, as a number and as a percent of the chosen item's patients (percent of those with the related item who also have the chosen one is in the hover text). Params: the chosen item, `top`, optional gender and age filters, and a period. "Related" means recorded for the same patient, at any time, and the limitation says that is not cause and not order.

**C. For one item, related items by a split, nos. 298-301** (a heatmap: related items down, age band, gender or year across). One template per chosen kind (diagnosis, test, medication, procedure), with a `related` choice (the kind of item in the rows) and an `across` choice.

**D. Whole matrices, nos. 302-309** (the most common N of two kinds, a cell is the patients with both)
302 diagnosis x test, 303 diagnosis x medication, 304 diagnosis x procedure, 305 test x medication, 306 test x procedure, 307 medication x procedure; 308 and 309 are diagnosis x test and diagnosis x medication with the **median days** from the diagnosis to the first test or medication (cells with under 5 patients are blank; same timing as the analytics templates `diagnosis-to-test-time` and `diagnosis-to-medication-time`). Same `measure` choices as A (patients; percent of the row; percent of the column).

**Design**
| Question | Decision |
|---|---|
| Files | One new file, `viz-catalog-heatmaps.js`: a table of item kinds (view, code and name expression, date column, filter) and small generator functions, so 39 templates are written as data, not as 39 hand-made queries. It reuses the `items()` top-N and unique-label helpers of `viz-catalog-relations.js` (moved to a shared helper file if the import becomes circular) |
| Chart | `heatmap` from V06: `labels` (columns), `group` (rows), `values`. Part A and D add `measure` and `order` as parameters; percent measures are worked out in SQL |
| Picker | The `concept` parameter type already exists (`domain: diagnosis / observation / medication / procedure`). The options come from the `*-concepts` lists in `tpl-options.js`; nothing new on the server |
| Safety | Read-only SQL through the same checked path; every template has `limitations`; patients counted once per item; same record imported twice changes nothing; no patient ids in any output |
| Availability | `requires` names both domains, so a template shows unavailable when one side has no records, with the reason |
| Large data | Top N chosen in SQL; the result is at most 40 rows by 12 columns (split by year is capped at the latest 12 years, by month 12, by age band about 10); the figure says what was left out |
| Numbers on screen | A cell shows its number when the grid is 15 x 15 or smaller; colour only above that |
| Drill from a chart | The row label of a heatmap or bar gets an **Explore this item** link that fills the picker of the matching "for one item" template. This is a link that sets parameters, not cross-filtering (which stays out of this round) |
| Demo data | `node synthetic.js --charts` gets a group S check: a floor per kind that matches what the generator makes (diagnoses and medications 15; observations 10; lab tests, vital signs, procedures and allergies 5; immunizations and encounter classes 3, since the generator has only 3 vaccines and 4 classes and nothing is invented to reach a round number), and at least 5 related items between the most common diagnosis, test, medication and procedure. The generator already links diagnoses to medications and tests in places; missing links are added under `patterns` in the task that finds them missing, as the rules above say |
| Honesty | Same limits as category I: recorded together is not caused by; a common item appears next to everything because it is common, so the percent-of-column and lift views are there to show that. Heatmaps of invented demo patterns say so |

**Not in this round:** hierarchical roll-up of codes (SNOMED or ATC groups: needs a terminology server), clustering of the rows (stays with no. 135 in V19d), cross-filtering, and saving a favourite heatmap.

### Waiting for data or analytics (not built until the need is met)
- M Disease progression: needs a clinician-agreed definition of stages, severity and states.
- O Statistical: needs survival, regression and model analytics to run first.
- P Research and evidence: needs study and literature data the app does not import.
- Q Knowledge and connectome: needs a symptom and concept knowledge source.
- Single templates elsewhere with the same problem (for example data provenance, cost by diagnosis without claim links) are marked unavailable in their task.

### Not in this round
Cross-filtering between charts, a free-form dashboard builder, AI-chosen or AI-generated charts, PDF and SVG export buttons, saved chart configurations.

### Synthetic data for testing the charts
The generator (`synthetic.js`, `synthetic-insurance.js`) is how a person sees and tests the charts without real data, so it must give every buildable template something visible. Tasks S01-S02 come before the core chart tasks.

**Measured on 500 patients, seed 42, default options:** Patient, Condition, MedicationStatement, Encounter, Observation, AllergyIntolerance, Immunization and Procedure resources; few procedures (329) and inpatient stays (61); times of day are spread evenly over 24 hours and encounters evenly over the months, so hour, weekday and season charts look flat.

| Charts | What the data needs | Where |
|---|---|---|
| H 106, 116, 117 | Season, weekday and hour patterns (winter respiratory peak, daytime clinics, round-the-clock emergencies) | new option `patterns` |
| E, L | Encounter end times that give a spread of durations; more procedures and stays | `patterns`; existing `enrich`, `inpatient` |
| K | Missing fields, duplicates, mixed units, impossible dates, uncoded records | existing `messy`, `uncoded` |
| L | Coverage and claims | existing `insurance` |
| D, I, J | Medication combinations, co-occurring diagnoses, diagnosis to test to treatment sequences, follow-ups done and missed | check what exists first; add under `patterns` only what is missing |
| G | Two groups that visibly differ (for example, with and without diabetes) | check; no invented effect beyond what `synthetic.js` already models |

Rules:
- New behaviour is behind the `patterns` option and draws from its own random stream (`rng2(id + ':pat')`), so the output with it off stays identical for the same seed (the existing convention).
- One button, **Chart demo data**, on Generate synthetic data: it ticks patterns, extra volume, inpatient detail and insurance, sets 500 patients and a batch name `chart_demo`. A second tick box for messy data is for the data quality charts.
- A coverage check (`node synthetic.js --charts` or a test file) generates the demo bundle and counts, per chart group, the records it needs; it fails when a group is empty.
- The rates are the generator's own assumptions. The page and README say the patterns are invented and are not findings.
- Each chart task, when a template shows nothing on demo data, adds what is missing to the generator in the same task, or notes why it cannot.

