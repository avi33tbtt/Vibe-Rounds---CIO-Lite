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
- [ ] M01c (S) Compare V2 / V3 and V4 / V5 for a plain-English query, side by side with the difference (with CSV)

### Reference ranges tab (L, split)
- [ ] R01a (S) Server: `lab-ranges.js` with self-test; lab limit table and settings in the start-up schema
- [ ] R01b (S) Routes: list, settings switches, add / delete a range, lab units
- [ ] R01c (S) Routes: CSV export and import (preview, then save)
- [ ] R01d (S) UI: Reference ranges tab (list, add / edit / delete, reset, switches)
- [ ] R01e (S) UI: CSV download, preview and import
- [ ] R01f (S) Patient explorer: flag lab results with these ranges

## Later
Deferred: "do next" skips these until asked.
- [ ] A05e (S) Output section: Save / Open saved session (needs a sessions table and routes). Left out of A05d on purpose
- [ ] A05f (S) Output section: Suggest next steps and Insights on all output (AI). They need the analytics catalog, which Lite does not have
- [ ] A02 (S) Connect to a FHIR server: server routes and host checks
- [ ] A03 (S) Connect to a FHIR server: UI
