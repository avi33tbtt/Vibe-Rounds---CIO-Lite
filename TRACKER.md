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
- [ ] O01 (S) Output section: Download CSV button on every output table (`public/output.js`)
- [ ] O02a (S) Save chat: `saved_chats` table and routes (list, save, open, delete), closed to the read-only role
- [ ] O02b (S) Save chat: UI in Ask in plain English (Save chat, saved list, open and continue, delete)

### Population / batch (M, split)
- [ ] P01a (S) Routes: database overview (batches, groups, counts) and population details
- [ ] P01b (S) UI: Population / batch section (pick, view details, use full population); Ask in plain English follows it, including batch groups (`custom-views.js`)
- [ ] P01c (S) Delete a batch or group: routes (administrator, import password) and button

### Patient data explorer (M, split)
- [ ] E01a (S) Routes: `/api/explorer/patients` and `/api/explorer/patient` on the chosen population
- [ ] E01b (S) UI: patient search, paging, open a record, overview and list tabs
- [ ] E01c (S) UI: timeline, lab trends, download patient JSON

### Drill-down mode (M, split)
- [ ] D01a (S) Server: `drilldown` flag on custom run returns case IDs per group (`sql-guard.js` / `routes-custom.js`)
- [ ] D01b (S) UI: toggle, case ID table in Output (with CSV), copy IDs, open a case in the explorer (needs E01b)

### Code enrichment (L, split)
- [ ] C01a (S) `code_enrichment` table, read-only access, coverage route
- [ ] C01b (S) Candidates route (bundled dictionary and SNOMED tables if present)
- [ ] C01c (S) AI propose route
- [ ] C01d (S) Review routes: approve, edit, reject, bulk approve, agreement
- [ ] C01e (S) UI: Code enrichment panel (load strings, propose, review)
- [ ] C01f (S) UI: reviewer vs AI agreement

### V3 / V5 modes (M, split; needs Code enrichment)
- [ ] M01a (S) Server: enrichment join in `custom-views.js`, `v3` / `v5` in the SQL guard and prompts, domain choice
- [ ] M01b (S) UI: V3 / V5 in the method picker, domain checkboxes, enrichment counts on the run; Saved queries, chats and output upload accept them
- [ ] M01c (S) Compare V2 / V3 and V4 / V5 for a plain-English query, side by side with the difference (with CSV)

## Later
Deferred: "do next" skips these until asked.
- [ ] A05e (S) Output section: Save / Open saved session (needs a sessions table and routes). Left out of A05d on purpose
- [ ] A05f (S) Output section: Suggest next steps and Insights on all output (AI). They need the analytics catalog, which Lite does not have
- [ ] A02 (S) Connect to a FHIR server: server routes and host checks
- [ ] A03 (S) Connect to a FHIR server: UI
