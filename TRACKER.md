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
All done, see [ARCHIVE.md](ARCHIVE.md).

### Visualization templates (XL, split; see PLAN.md "Visualization templates")
Read that section first; open [the blueprint](docs/VISUALIZATION_TEMPLATES_BLUEPRINT.md) only for the numbers a task names. Every task ends with `node --check`, the module's `--selftest`, and for templates a run on PostgreSQL with synthetic data and a look at the chart in a browser (label present, HTML download opens offline). A template the data cannot support is listed as unavailable with the reason, and noted when the task is archived. If a task is too big for one session, split it here first.

**Foundation**

**Test data** (see PLAN.md "Synthetic data for testing the charts")

**Core clinical charts**

**Comparison and time**

**Distribution heatmaps and cross-links** (category S, nos. 271-309; see PLAN.md "Distribution heatmaps and cross-links"; no new chart types)
- [ ] S03 (S) Chart demo data check: group S in `node synthetic.js --charts` (at least 15 items per kind; at least 5 related items for a demo diagnosis, test, medication and procedure); add missing links under `patterns` only if the check fails
- [ ] V26 (S) S part 1: shared helpers and `viz-catalog-heatmaps.js` (item-kind table, `measure`, `order`, `across`, top N, small-cell warning), first template no. 271 (diagnoses and conditions)
- [ ] V27 (S) S part 2: nos. 272-280 (observations, lab tests, vital signs, medications, procedures, immunizations, allergies, encounter types, lab result status)
- [ ] V28 (S) S part 3: for one diagnosis, all tests, medications, procedures, other diagnoses, encounter types, nos. 281-285 (concept picker, percent of the chosen item's patients)
- [ ] V29 (S) S part 4: for one test and for one medication, nos. 286-293
- [ ] V30 (S) S part 5: for one procedure, nos. 294-297, and related items by split, nos. 298-301
- [ ] V31 (S) S part 6: whole matrices, nos. 302-307, and median days from diagnosis to first test or medication, nos. 308-309
- [ ] V32 (S) S part 7: **Explore this item** link from heatmap and bar labels to the matching "for one item" template (sets parameters only); README and blueprint tables checked

**Relationships, pathways, population**
- [ ] V19d (S) I part 4: relationship map, patient similarity, cluster heatmap, nos. 133-135 (each needs an agreed definition first; list as unavailable if none)
- [ ] V20 (S) J part 1: funnels, Sankey, journeys, nos. 136-142
- [ ] V21 (S) J part 2: follow-up, care gaps, pathways, nos. 143-150
- [ ] V22 (S) K: data quality, nos. 151-165
- [ ] V23 (S) L: claims and utilization, nos. 166-175
- [ ] V24 (S) N: population health, nos. 191-205

**Dashboards**
- [ ] V25 (M) R: composite dashboards, nos. 256-270, from templates already built (270 needs AI selection: unavailable)

### Analytics round 2 (see PLAN.md "Analytics round 2")
P08 (charts) is replaced by the Visualization templates tasks above.
- [ ] P09 (M) Include / exclude conditions

## Later
Deferred: "do next" skips these until asked.

- M: disease progression, nos. 176-190 (needs agreed stage and state definitions)
- O: statistical charts, nos. 206-225 (needs the statistical analytics first)
- P: research and evidence, nos. 226-240 (needs study and literature data)
- Q: knowledge and connectome, nos. 241-255 (needs a knowledge source)
