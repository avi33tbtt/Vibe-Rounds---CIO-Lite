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
- [ ] R01c (S) Routes: CSV export and import (preview, then save)
- [ ] R01d (S) UI: Reference ranges tab (list, add / edit / delete, reset, switches)
- [ ] R01e (S) UI: CSV download, preview and import
- [ ] R01f (S) Patient explorer: flag lab results with these ranges

### Analytics tab order (S)
- [ ] UI01 (S) Reorder the Analytics tab sections: AI settings, Generate synthetic data, Population / batch, Patient data explorer, Code enrichment (V3 / V5), Saved chats, Saved queries, Ask in plain English, Output (see PLAN.md "Analytics tab order"; cohort sections are inserted by H01f and H01g)

### Cohorts (L, split)
- [ ] H01a (S) Server: `cohorts` table (start-up schema, closed to the read-only role and the SQL guard); `cohort-criteria.js` (criteria check, copied from the source `prepareCriteria`) with self-test
- [ ] H01b (S) Routes: list, get, create (becomes the active one), edit, delete; one population per cohort (`routes-cohorts.js`)
- [ ] H01c (S) Routes: activate, deactivate, rebind (orphan cohort, population deleted)
- [ ] H01d (S) Scope: the active cohort narrows `buildScope` (`custom-views.js`): plain-English runs, drill-down, compare; the scope in Output names the cohort
- [ ] H01e (S) Scope: the active cohort also limits Population details, Patient data explorer and Code enrichment
- [ ] H01f (S) UI: "Create a cohort" section (name, description, criteria, population from the picker, Create, Refresh), placed after Population / batch
- [ ] H01g (S) UI: "Existing cohorts" section and active cohort bar (list, patient count, activate, deactivate, rebind, delete), placed after Create a cohort

## Later
Deferred: "do next" skips these until asked.
- [ ] A05e (S) Output section: Save / Open saved session (needs a sessions table and routes). Left out of A05d on purpose
- [ ] A05f (S) Output section: Suggest next steps and Insights on all output (AI). They need the analytics catalog, which Lite does not have
- [ ] A02 (S) Connect to a FHIR server: server routes and host checks
- [ ] A03 (S) Connect to a FHIR server: UI
