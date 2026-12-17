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

On the **Analytics** tab: save a provider, key and model under **AI settings** (kept in the database, encrypted), set up the read-only connection (`db-readonly.sql`), then chat with the assistant. **Run query** writes one query per question; **Help me plan** talks through what this data can answer and can propose a query (press **Use this query** to move it into the editor). Check the SQL, run it, and the result is added to **Output** together with the query that gave it. Each output table has a **Download CSV** button. Each output also has a copy icon and a **Save query** button; saved queries (yours only, kept in the database) are listed under **Saved queries**, where you can load, copy or delete them.

## Analytics templates

On the **Analytics** tab, open **Analytics templates**, pick a ready-made question (patient count, patients by gender), set gender and age, check the question and SQL, and press **Run template**. The result is added to **Output** with its question and values; **Drill down** and **Download CSV** work as for other runs, and the output JSON keeps the template specification. No AI model is used.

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
| `LLM_PROVIDER` | `openrouter` (default), `openai`, `anthropic` or `gemini` |
| `SETTINGS_SECRET` | Encrypts the AI key saved on the Analytics tab (stored in the `app_settings` table, so it survives reloads, restarts and redeploys). Falls back to `ADMIN_PASSWORD`. If it changes, enter the key again |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Optional AI key and model for that provider (used when nothing is saved on the page) |
| `DATABASE_READONLY_URL` | Optional. SELECT-only connection for AI-written SQL. When it is empty, the app creates the role `cio_readonly` itself at start-up through `DATABASE_URL` (the database user must be allowed to create roles; the password is derived from `SETTINGS_SECRET` or `ADMIN_PASSWORD`). Do not put your normal `DATABASE_URL` here: it logs in as the owner and can write, so the app ignores it (and any other URL that is not read-only) and uses the automatic role. If the automatic role is refused, create it by hand with `db-readonly.sql` and set this to the `cio_readonly` login. `DB_RO_USER`, `DB_RO_PASSWORD` also work |
| `IMPORT_MAX_BYTES` | Largest import request (default `512mb`) |
| `JSON_MAX_BYTES` | Largest other request (default `1mb`) |

## Deploy (Render)

Quickest: **New > Blueprint** on Render and pick this repository (`render.yaml`). Render asks for `ADMIN_PASSWORD` and `IMPORT_PASSWORD`; passwords are never kept in the repository. Or by hand:

1. Create a PostgreSQL database and a Web Service from this repository.
2. Build command `npm install`, start command `npm start`.
3. Set `DATABASE_URL` (the database's internal URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `IMPORT_PASSWORD`. Render sets `PORT`.
4. For a custom domain, add it to `COHORT_ALLOWED_HOSTS`.

## Imports

Each batch name gets its own tables, for example `fhir_patient_<batch>`. A batch name needs 1 to 30 letters or digits after other characters become `_`. Importing the same batch again updates matching resources.

Plan and history: [PLAN.md](PLAN.md), [TRACKER.md](TRACKER.md), [ARCHIVE.md](ARCHIVE.md).
