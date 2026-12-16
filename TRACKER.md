# CIO Lite: Task Tracker

Plan: [PLAN.md](PLAN.md) · Finished tasks: [ARCHIVE.md](ARCHIVE.md)

## How "do next" works
1. Do **only** the first unticked task below.
2. Copy code from the source repo (commit `2bfb7f3`); extract by line range instead of retyping.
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
- [ ] A01a (S) Synthetic data: copy `synthetic.js`, `synthetic-insurance.js`, terminology block; add `/api/synthetic/generate`
- [ ] A01b (S) Synthetic data: add the Analytics tab and its form; download and import as a batch
- [ ] A02 (S) Connect to a FHIR server: server routes and host checks
- [ ] A03 (S) Connect to a FHIR server: UI
- [ ] A04 (S) AI settings: routes and UI
- [ ] A05a (S) Plain English: SQL guard and read-only database connection
- [ ] A05b (S) Plain English: draft and run routes, population / batch list, V1 / V2 / V4 mode
- [ ] A05c (S) Plain English: UI, results table and chart
