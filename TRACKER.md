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
- [ ] V01 (S) Plotly: add pinned `plotly.js-strict-dist-min`, `/vendor/plotly.js`, lazy load, CSP check, trace-type check
- [ ] V02 (S) `public/viz-chart.js`: `CioChart.draw`, `withBrand` (Vibe Rounds label), bar, line, pie / donut, KPI card
- [ ] V03 (S) Output bar chart moves to `CioChart`; **Download HTML** button (self-contained, escaped, context lines)
- [ ] V04 (S) Engine: definition format, `viz-compile.js`, `routes-viz.js` (catalog, preview, run), self-tests
- [ ] V05 (S) `public/viz.js` section, Output integration, saved and uploaded runs redraw
- [ ] V06 (S) Histogram, box, grouped and stacked bar, treemap, heatmap

**Test data** (see PLAN.md "Synthetic data for testing the charts")
- [ ] S01 (S) Synthetic `patterns` option: season, weekday and hour patterns, encounter durations; output unchanged when off; self-test
- [ ] S02 (S) **Chart demo data** button and chart coverage check

**Core clinical charts**
- [ ] V07 (S) A: population and demographics, nos. 1-12
- [ ] V08 (S) B: diagnoses, nos. 13-24
- [ ] V09 (S) C part 1: tests, nos. 25-34
- [ ] V10 (S) C part 2: tests, nos. 35-44 (density, range, bullet, scatter, small multiples)
- [ ] V11 (S) D: medications, nos. 45-56
- [ ] V12 (S) E: procedures, immunizations, encounters, nos. 57-70
- [ ] V13 (S) F part 1: patient timelines and trajectories, nos. 71-77 (patient picker, download confirmation)
- [ ] V14 (S) F part 2: patient views, nos. 78-85

**Comparison and time**
- [ ] V15 (S) G part 1: cohort comparison, nos. 86-95
- [ ] V16 (S) G part 2: nos. 96-103 (radar, Venn / UpSet, parallel coordinates)
- [ ] V17 (S) H part 1: trends, nos. 104-111
- [ ] V18 (S) H part 2: intervals and calendars, nos. 112-120

**Relationships, pathways, population**
- [ ] V19 (M) I: co-occurrence, correlation and networks, nos. 121-135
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
