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

### Analytics templates (XL, split; see PLAN.md "Analytics templates")
Read that section first; open the blueprint only for the part a task names. Every task ends with `node --check`, the module's `--selftest`, and for routes a run on PostgreSQL with synthetic data.

**Options from the data**

**First templates**

**Saving your own**

**Rest of the catalog**

**Finish**
All done, see [ARCHIVE.md](ARCHIVE.md).

**After the templates**
All done, see [ARCHIVE.md](ARCHIVE.md).

### Research orchestrator (L, split; see PLAN.md "Research orchestrator")


### Context suggestions (L, split; see PLAN.md "Context suggestions")
- [ ] C02 (S) Compiler and English: population by diagnosis (`population.concept`, inside the active cohort), self-test, run on PostgreSQL
- [ ] C03 (S) `context.js`: prompt (diagnosis and template list only), allowed systems, code-format checks (SNOMED, LOINC, RxNorm), temporal rules, reply checks; self-test with a stand-in model reply (invented code, bad system, unknown template, bad settings dropped)
- [ ] C04 (S) Templates `reading-interval` and `diagnosis-test-coverage` (V4), self-test, run on PostgreSQL
- [ ] C05 (S) `routes-context.js`: `/api/context/diagnoses` and `POST /api/ai/context/suggest` with status per suggestion from the data
- [ ] C06 (S) `POST /api/context/run`: element and pathway runs through the template run
- [ ] C07 (S) UI `public/context.js`: diagnosis picker, AI-suggested element and pathway cards with status, click to run, results in Output
- [ ] C08 (S) README section; end-to-end check on PostgreSQL and in a browser with a stand-in model (real provider only if a key is available)

## Later
Deferred: "do next" skips these until asked.
