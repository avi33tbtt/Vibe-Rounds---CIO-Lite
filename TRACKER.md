# CIO Lite: Task Tracker

Plan: [PLAN.md](PLAN.md) · Finished tasks: [ARCHIVE.md](ARCHIVE.md)

## How "do next" works
1. Do **only** the first unticked task below.
2. Copy code from the source repo (commit `2bfb7f3`; `433ff95` for the sections added 2026-12-16); extract by line range instead of retyping.
3. Check it (`node --check`, and a quick run where possible).
4. Move the task line to `ARCHIVE.md` with the date.
5. Commit as `<ID>: <title>` and push.

## Sizes
S = one short session. Anything M or larger is already split into S chunks (`a`, `b`, `c`). If a chunk turns out bigger, split it here first.

## Tasks

### Setup
All done, see [ARCHIVE.md](ARCHIVE.md).

### Server base (M, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Login (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Header (M, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Database tab (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Import API (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Import tab (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Finish
All done, see [ARCHIVE.md](ARCHIVE.md).

### Analytics tab
All done, see [ARCHIVE.md](ARCHIVE.md).

### Output and chat (S each)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Population / batch
All done, see [ARCHIVE.md](ARCHIVE.md).

### Patient data explorer (M, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Drill-down mode (M, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Code enrichment (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### V3 / V5 modes (M, split; needs Code enrichment)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Reference ranges tab (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Analytics tab order (S)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Cohorts (L, split)
All done, see [ARCHIVE.md](ARCHIVE.md).

### Analytics templates (XL, split; see PLAN.md "Analytics templates")
Read that section first; open the blueprint only for the part a task names. Every task ends with `node --check`, the module's `--selftest`, and for routes a run on PostgreSQL with synthetic data.

**Foundation**
- [ ] T01a (S) `tpl-spec.js`: specification v1 and parameter types (blueprint §5): validate, refuse unknown keys, canonical form, `spec_hash`; self-test
- [ ] T01b (S) `tpl-english.js`: question from a specification (§6): display terms, unit of analysis, absent values worded properly; self-test
- [ ] T01c (S) `custom-views.js`: `code_system` on `rx`, `pr`, `im`, also under V3 / V5; add it to the view list in the AI prompt; check plain-English runs still work

**First path, end to end**
- [ ] T02a (S) `tpl-compile.js`: definition format, `$n` value binding, population filters (gender, age), mode choice; output passes `checkQuery`; self-test
- [ ] T02b (S) First two definitions (patient count, gender distribution) and `routes-templates.js`: list, get, preview
- [ ] T02c (S) Move the run step of `routes-custom.js` into a shared function that takes `values` (drill-down too); `POST /api/templates/run`; custom runs behave as before
- [ ] T02d (S) UI: "Analytics templates" section before Ask in plain English: list, gender and age controls built from the schema, English and SQL preview with values, Run
- [ ] T02e (S) Output for template runs: show the question and values, drill-down and CSV work, no Save query; output JSON download and upload keep the specification

**Options from the data**
- [ ] T03a (S) `tpl-options.js`: capabilities of the chosen population (tables, row counts, date coverage); catalog status ready / partial / unavailable
- [ ] T03b (S) Option lists: diagnosis, test, medication, procedure, vaccine concepts (system + code + display + patients), search, capped
- [ ] T03c (S) Option lists: gender, encounter class, unit, severity, payer type, grouping fields, date range
- [ ] T03d (S) UI controls: searchable concept picker, lists, numbers, date range and "last N months", group by, statistics; options reload when the population changes

**First templates**
- [ ] T04a (S) Age distribution; count by age band and gender
- [ ] T04b (S) Diagnosis frequency; patients with one diagnosis; with two
- [ ] T04c (S) Test frequency; value distribution; mean / median by gender or age band (one unit at a time, record de-duplication)
- [ ] T04d (S) Test trend over time; tests per patient (relative period from the as-of date)
- [ ] T04e (S) UI: library search, categories, status badges, purpose and limitations before configuring

**Saving your own**
- [ ] T05a (S) `analytics_templates` table (private: `readonly.js`, `sql-guard.js`, start-up before the lock); `/api/my-templates`, owner only, version on change
- [ ] T05b (S) UI: save, rename, duplicate, open, delete; warn when a saved value is not in the current data

**Rest of the catalog**
- [ ] T06a (S) Medication, procedure, immunization frequency
- [ ] T06b (S) Encounters by type and period; time since last encounter; allergies
- [ ] T06c (S) Co-occurring diagnoses; cohort A vs B
- [ ] T06d (S) Payer distribution; claims use and amounts (check the claim fields first)
- [ ] T06e (S) Missingness of supported fields; date coverage and resource counts
- [ ] T06f (S) Abnormal / high / low results using the Reference ranges (range source shown)

**Finish**
- [ ] T07a (S) Tests on hard data: empty domain, several batches with repeated records, two code systems, missing dates, mixed units, wrong values, large results
- [ ] T07b (S) README section, limitations, check the Definition of done (blueprint §14)

## Later
Deferred: "do next" skips these until asked.
- [ ] A05e (S) Output section: Save / Open saved session (needs a sessions table and routes). Left out of A05d on purpose
- [ ] A05f (S) Output section: Suggest next steps and Insights on all output (AI). They need the analytics catalog, which Lite does not have
- [ ] A02 (S) Connect to a FHIR server: server routes and host checks
- [ ] A03 (S) Connect to a FHIR server: UI
