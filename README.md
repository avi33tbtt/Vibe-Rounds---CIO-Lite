# Vibe Rounds - CIO Lite

Sign-in, database setup and FHIR data import, taken from [VibeRounds-Clinical-Analytics-App](https://github.com/avi33tbtt/VibeRounds-Clinical-Analytics-App).

Prototype only, not for clinical use. Use synthetic data, or data that is consented, de-identified and ethically approved.

## Run locally

Needs Node 18+ and PostgreSQL.

```sh
npm install
cp .env.example .env   # then edit it
npm start
```

Open http://localhost:3001 and sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. On the **Database** tab, click **Initialize database**. On the **Import data** tab, tick the confirmation, choose files, click **Extract and normalize**, then **Import to Database**. Initializing and importing ask for `IMPORT_PASSWORD`.

## Ask in plain English

On the **Analytics** tab: save a provider, key and model under **AI settings** (kept in the database, encrypted), set up the read-only connection (`db-readonly.sql`), then chat with the assistant. **Run query** writes one query per question; **Help me plan** talks through what this data can answer and can propose a query (press **Use this query** to move it into the editor). Check the SQL, run it, and the result is added to **Output** together with the query that gave it. Each output table has a **Download CSV** button. Charts are drawn with Plotly, carry a **Vibe Rounds** label, and have a **Download HTML** button: one self-contained file (about 5 MB) that opens offline. Each output also has a copy icon and a **Save query** button; saved queries (yours only, kept in the database) are listed under **Saved queries**, where you can load, copy or delete them.

## Analytics templates

On the **Analytics** tab, open **Analytics templates** to ask a ready-made question without writing SQL or using an AI model. There are 59 templates in the library, grouped by category:

| Category | Templates |
|---|---|
| Population, demographics | patient count, patients by gender, age distribution, patients by age band and gender |
| Diagnoses, comparison | most common diagnoses, patients with a diagnosis, patients with two diagnoses, diagnoses found together, group A vs group B |
| Tests | most common tests, distribution of a result, mean and median, trend over time, tests per patient, high / low / abnormal results (uses the **Reference ranges** tab) |
| Medications, procedures, immunizations | most common of each |
| Encounters, allergies | encounters by type, time since last encounter, allergies by substance and severity |
| Insurance and claims | payer distribution, claims by type, claim amounts |
| Data quality | missing values by field, date coverage and record counts, records repeated under different ids, impossible dates and values, tests in more than one unit |
| Per patient, trends, change and timing | diagnoses, medications and encounters per patient, diagnosis by age band and gender, first diagnoses and encounters over time, test summary statistics, first-to-latest change, time from diagnosis to medication or test |
| Medication detail | a medication over time, medications recorded together, with and without a diagnosis, time on record |
| Multimorbidity | most common diagnosis pairs and sets of three, which of two diagnoses came first |
| Utilization | length of stay, repeat visits, procedures over time, tests by encounter type |
| Care quality | patients overdue for a test, follow-up visit after diagnosis, diagnosis to test to medication completion |
| Comparison | a test result, medications and encounters compared between patients with diagnosis A only and B only; encounters in two periods |

**How to use it.** Search or pick a category, choose a template and read its purpose and limitations. Set its values: the lists (genders, tests, units, payers, diagnoses and so on) come from the loaded data, with patient counts. Templates the chosen population cannot run show as *partial* or *not available*, with the reason. The English question and the SQL update together; press **Run template**. The result is added to **Output** with its question and values; **Download CSV** works as for other runs, and **Drill down** works where the template supports it (otherwise the reason is shown). The output JSON keeps the template specification.

**Your own templates.** Save the current values as a template of your own (kept in the database, yours only, up to 200). You can open, rename, duplicate and delete them. When you open one, a warning names anything it uses that the current data does not have. Template runs have no **Save query**: a template's values are bound separately, so it is saved as a template instead.

**Safety.** The browser sends a specification, never SQL. The server checks it, writes the SQL with values bound as `$1`, `$2` and so on, checks it with the same guard as other queries, and runs it on the read-only connection. Groups under 5 patients get a small-number warning (they are not hidden).

**Limitations.**
- Prototype only, not for clinical use. A count is not a diagnosis, and an absent record does not mean the event did not happen.
- Each template lists its own limitations before you run it. Common ones: diagnoses, medications and procedures match the chosen code and code system only, at any time, with no related codes; two diagnoses are counted together even if recorded years apart; a patient with several values is counted under each, so shares can add to more than 100.
- Age and "time since" are counted from the latest clinical date in the data, not from today. That date ignores immunization and claim dates.
- Patients are counted once. Records imported into more than one batch are counted once only where they carry a record id; without one, results with the same value and unit and no date count as one.
- Test results are never unit-converted or mixed: one test and one unit at a time. Results with no number are left out of value templates. The range on a result is not unit-converted.
- High / low / abnormal uses, in order, the Reference ranges tab, the range on the result, its own flag, the demo default and the dictionary limit. Demo defaults and dictionary limits are not clinician reviewed.
- Claim amounts are never added across currencies. Cancelled, draft and entered-in-error claims are left out. Coverage records are not limited to the current one.
- Group A vs B compares two diagnoses inside the current population. Saved cohorts are not compared, because one cohort is always active and limits every read. Groups are not matched or adjusted.
- Results are cut at 1000 rows and drill-down IDs at 500.
- Not included: a block builder, sharing or exporting templates, AI-written templates, and new chart types beyond the Output bar chart (planned: see PLAN.md "Visualization templates").

Developers: each `tpl-*.js` and routes module has `node <file> --selftest`; `test-templates-hard.js` runs every template on hand-made hard data (set `TEST_DATABASE_URL` to an empty PostgreSQL database).

## Visualization templates

On the **Analytics** tab, open **Visualization templates**: choose a chart, set its values and press **Draw chart**. It is added to **Output** with its table, the **Vibe Rounds** label and **Download HTML**; saved sessions and uploaded output files redraw it. Templates nos. 1-120 and 121, 122, 125, 126, 131 of the 270 planned are in (no. 83, disease progression, is listed as unavailable); the rest are in TRACKER.md. **Cohort comparison** (nos. 86-103; the overlap chart, no. 102, also counts patients with both) compares patients with diagnosis A only against patients with diagnosis B only; saved cohorts are not compared. **Patient timelines** (nos. 70-77) draw one patient's record: choose the patient in the template. Those runs stay on screen only: they are not kept in saved sessions or output files and are not sent to the AI.

## Context suggestions (AI)

On the **Analytics** tab, open **Context suggestions**, search for a condition or finding (diagnoses, and coded findings recorded as observations; or type any term, such as fever, whose runs then cover all patients) and press **Suggest elements and pathways**. It uses the AI provider under **AI settings**.

- **Elements** are data to look at around the diagnosis (tests, other conditions, medications, procedures, vaccines), each with a FHIR resource and a standard code (LOINC, SNOMED CT, RxNorm or CVX).
- **Pathways** are ordered sets of built-in analytics templates, with their timing. A timing rule is marked **applied** only when the template has a setting for it; otherwise it is shown as text and **not applied**.

The model is asked in the background (the page checks every few seconds), so a slow model no longer ends in HTTP 502.

Each card says **Ready**, **Partial** or **Not in this data**, with the reason. **Run element** or **Run pathway** adds the results to **Output** (tick **Drill down** first to list case IDs too). No AI model is used to run them, and a step that cannot run does not stop the others.

What a run shows:

- A test: its value distribution, its trend over time and its high / low results (reference ranges).
- A condition: how many patients have both diagnoses, counted over all patients of the population.
- A medication, procedure or vaccine: the most common ones among patients with the diagnosis, **not only the suggested code**.

**What the model gets:** the diagnosis (code system, code and its name as recorded in the data) and the template list. No patient data and no counts.

**Limits:** codes are checked for their format and check digit only, **not against a terminology server**, so a code can be well formed and still wrong: check it before relying on it. Suggestions that fail a check are left out and listed under the cards. A test recorded in a different unit from the suggested one is run in the unit of the data. Suggestions are kept only in the page and are cleared when the population or cohort is changed there; if another administrator changes the active cohort, a run uses the new one (each result names it). This is descriptive analytics, not clinical advice.

## Connect to a FHIR server

On the **Analytics** tab, open **Connect to a FHIR server**, pick a preset (the public HAPI and SMART sandboxes need no login), press **Test connection**, then **Fetch and import as batch** (up to 2,000 patients). Logins: access token, username / password, OAuth2 client secret, SMART Backend Services private key, or custom headers. Secrets are kept in memory only, for as long as the fetch runs.

Only administrators can use it, both buttons ask for the import password, and fetching needs the confirmation on the **Import data** tab. The server only contacts `https` addresses that are not on a private network. Settings (all optional): `EHR_BASE_URL`, `EHR_ALLOWED_HOSTS` (restrict to these hosts), `EHR_ALLOW_HTTP=1` (trusted network only), `EHR_BULK_TIMEOUT_MIN`. Jobs live in memory: a restart stops a running fetch (what was imported stays in the batch).

## Research orchestrator (AI)

On the **Analytics** tab, open **Research orchestrator**, enter how many steps to run (1-10) and press **Start research**. It uses the AI provider under **AI settings** and explores the active cohort. At each step the model picks one analysis (an analytics template where one fits, otherwise its own query), the server runs it on the read-only connection, and the model writes insights about the cohort and about groups of patients. Each step is added to **Output** as a run, with its insights under **Research insights**. When the steps are done, give another number and press **Run more steps**; type your own input at any time (it is used from the next step on). In **Auto run** a failed or unreadable step is tried again by itself (after 10, 30 and 60 seconds). Choose **Step by step** to run one step per **Next step** click. **Stop after this step** ends a run early; **New research** starts again.

**Context suggestions as a guide.** With **Use context suggestions** ticked (the default), the first step is preceded by one extra AI request per diagnosis, for the cohort's two most common diagnoses, using the same feature as the **Context suggestions** panel. The model gets the suggested elements and care pathways that can run on the data (ready or partial; not those missing from the data) as ready-made analyses, with each pathway in its order, and uses them as its main guide before exploring on its own. The suggestions are fetched once per research and kept in the page. If they cannot be fetched, the research simply goes on without them. Everything the model chooses is checked exactly as before.

**Download insights (HTML)** saves the insights only (tick **Include case IDs** to add them), then offers the whole output (JSON) with tables and queries.

**What the model gets:** the cohort name and size, concept names, codes and counts, the template list, aggregated result tables and your input. Never patient ids or records: patient insights name result rows, and the case IDs behind them are attached in your browser. Its own queries must aggregate and may not read names, addresses, identifiers, notes or the patient resource; columns holding a patient id are removed. These are safeguards for a prototype, so still use only synthetic or properly de-identified data.

**Limits:** each step calls the model at least twice, so free models may hit rate limits (press the button again to retry). Insights are AI-written, descriptive and unadjusted: check them against the tables. A research is at most 50 steps, is kept only in the page (gone after a reload, not part of a saved session), and stops if the active cohort changes.

## Insights on all output (AI)

In the **Output** section, **Insights on all output (AI)** sends the result tables of every run to the AI provider saved under **AI settings** and shows a short reading: overview, key findings, connections across runs, caveats and suggested next analyses. What is sent: run titles, the question a template answers, column names and at most 40 rows per table (14 columns, long text cut). Columns that look like patient identifiers or free text are removed on the server, case IDs from **Drill down** are never part of the output data, and the screen says what was sent. The reading is marked AI-generated, is descriptive and unadjusted, and is not shown again after a reload (it is not part of a saved session).

## Suggest next steps (AI)

In the **Output** section, **Suggest next steps (AI)** sends the same shrunk result tables as Insights (see above), plus the analytics templates the chosen population can run, and your earlier choices. The model replies with a short summary, flagged findings (important, unusual, caution, data quality, note) and up to four templates to run next. It can only pick from the template library. Every suggestion is checked on the server with the same preview as the Analytics templates box: a template that cannot run on the population, settings that do not pass, and a code, code system or unit that is not in a table you have seen are all left out. Nothing runs until you press **Run** on a suggestion; it then runs on the chosen population and active cohort and is added to Output (without Drill down). **Skip**, **Mark important** and **Dismiss** go back with the next request so the model does not repeat itself. These choices and the cards live in the page only: they are gone after a reload and are not part of a saved session.

## Saved sessions

In the **Output** section, **Save session** keeps every run below (tables, queries, template questions and values) under a name in the database; **Open saved session** lists your sessions, where you can open, rename or delete them. Each person sees only their own (up to 50). Saving under an existing name asks before replacing it. Opening a session replaces what is in Output now. Only what Output already shows is kept: aggregated tables, never case IDs from **Drill down** (run the query again with Drill down on to get them). The chat is not part of a session; chats have their own save list. A session may be up to 20 MB (`SESSION_MAX_BYTES`).

## Cohorts

On the **Analytics** tab, **Create a cohort**: select a population, give a name and description, and write a SQL query, either a condition on the patients (`gender = 'female'`) or a query returning `patient_id` (`SELECT patient_id FROM dx WHERE code = '44054006'`). Under **Existing cohorts**, activate a cohort, or **Edit** (name, description, SQL query) or **Delete** one of your own. One cohort is always active and every query runs on it (for everyone who uses the server); deactivating or deleting it goes back to the full cohort of its population. Each population has a `<name>-cohort-full` cohort, and deleting a population deletes its cohorts. Changing cohorts needs an administrator.

## Drill down

Tick **Drill down** under **Run query** to also get the case IDs behind each group count. They appear under the result in **Output**, with copy and CSV buttons; click an ID to open the patient. The IDs are not sent to the AI model and are not included in **Download output JSON**.

## Patient data explorer

On the **Analytics** tab, open **Patient data explorer** to search the patients of the chosen population by id, name, condition, drug, lab, procedure, gender or age, and open one to see the imported records, a timeline and lab trends, or download the record as JSON. Read-only. Lab results are flagged using the ranges on the **Reference ranges** tab, then the range or H/L flag on the result, the demo default range (not clinician reviewed), and the dictionary limit.

## Delete a batch

On the **Analytics** tab, under **Population / batch**, pick a batch or batch group and press **Delete batch / group**. Administrators only; asks for `IMPORT_PASSWORD`. It cannot be undone.

## Settings (`.env`)

| Name | Meaning |
|---|---|
| `PORT` | Web port (default 3001) |
| `DATABASE_URL` | PostgreSQL connection string. If set, the `DB_*` values are ignored |
| `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT` | Separate connection values (`DB_PORT` defaults to 5433; PostgreSQL usually uses 5432) |
| `DB_SSL` | `true` to use TLS, `false` to turn it off. With `DATABASE_URL`, a `.render.com` host uses TLS by default |
| `DB_SSL_CA` | Extra certificate authority (PEM text or file path) |
| `DB_SSL_INSECURE` | `true` skips the certificate check. Avoid |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | First administrator, created at start-up. Password needs 12+ characters |
| `IMPORT_PASSWORD` | Required to initialize or import. Without it both are refused |
| `SESSION_HOURS` | How long a sign-in lasts |
| `HOST` | Listen address. Default is this machine only, or all interfaces on Render |
| `COHORT_ALLOWED_HOSTS` | Comma-separated host names the app answers to |
| `LLM_PROVIDER` | `openrouter` (default), `openai`, `anthropic`, `gemini` or `nvidia` |
| `SETTINGS_SECRET` | Encrypts the AI key saved on the Analytics tab (stored in the `app_settings` table, so it survives reloads, restarts and redeploys). Falls back to `ADMIN_PASSWORD`. If it changes, enter the key again |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Optional AI key and model for that provider (used when nothing is saved on the page) |
| `DATABASE_READONLY_URL` | Optional. SELECT-only connection for AI-written SQL. When it is empty, the app creates the role `cio_readonly` itself at start-up through `DATABASE_URL` (the database user must be allowed to create roles; the password is derived from `SETTINGS_SECRET` or `ADMIN_PASSWORD`). Do not put your normal `DATABASE_URL` here: it logs in as the owner and can write, so the app ignores it (and any other URL that is not read-only) and uses the automatic role. If the automatic role is refused, create it by hand with `db-readonly.sql` and set this to the `cio_readonly` login. `DB_RO_USER`, `DB_RO_PASSWORD` also work |
| `IMPORT_MAX_BYTES` | Largest import request (default `512mb`) |
| `JSON_MAX_BYTES` | Largest other request (default `1mb`) |
| `SESSION_MAX_BYTES` | Largest saved session (default `20mb`, at most `24mb`) |

## Deploy (Render)

Quickest: **New > Blueprint** on Render and pick this repository (`render.yaml`). Render asks for `ADMIN_PASSWORD` and `IMPORT_PASSWORD`; passwords are never kept in the repository. Or by hand:

1. Create a PostgreSQL database and a Web Service from this repository.
2. Build command `npm install`, start command `npm start`.
3. Set `DATABASE_URL` (the database's internal URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `IMPORT_PASSWORD`. Render sets `PORT`.
4. For a custom domain, add it to `COHORT_ALLOWED_HOSTS`.

## Imports

Each batch name gets its own tables, for example `fhir_patient_<batch>`. A batch name needs 1 to 30 letters or digits after other characters become `_`. Importing the same batch again updates matching resources.

Plan and history: [PLAN.md](PLAN.md), [TRACKER.md](TRACKER.md), [ARCHIVE.md](ARCHIVE.md).

## Chart demo data

On **Generate synthetic data**, **Chart demo data** fills in settings for trying the charts (500 patients, calendar patterns, extra volume, inpatient detail, insurance, batch `chart_demo`). Tick **Messy data** too for the data quality charts. The season, weekday, hour and duration patterns are invented by the generator: they are not findings. `node synthetic.js --charts` checks that each chart group has records to draw from.
