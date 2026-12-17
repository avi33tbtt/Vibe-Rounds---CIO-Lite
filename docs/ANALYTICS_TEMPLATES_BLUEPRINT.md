# CIO Lite — Analytics Template Library & Clinical Analytics Composition Engine
Version: 1.0  
Status: Implementation blueprint  
Baseline: Uploaded `Vibe-Rounds---CIO-Lite-main.zip` (snapshot dated 2026-12-16) plus the supplied Clinical Analytics Lego Block Library proposal.

## 1. Product objective

Extend CIO Lite with a reusable **Analytics Template Library**. A user selects an analytical question, configures its parameters using values discovered from the imported FHIR dataset, and sees two synchronized previews:

1. A plain-English question describing exactly what will be measured.
2. The SQL that will be executed.

Changing a parameter must update both previews immediately. The user can inspect the SQL and run the analysis through the existing read-only analytics pipeline. Results continue to flow into the existing Output experience, including CSV export and case-ID drill-down where supported.

The first release is a curated template system, not an unrestricted visual SQL editor. It establishes a typed, reusable specification that can later power a Lego Block Builder, analytical patterns, shared templates and LLM-assisted composition.

### Product promise

> Choose an analytical question, select the clinical concepts and population from your own dataset, inspect the generated English and SQL, and run a reproducible analysis without writing SQL.

## 2. Baseline: what already exists and must be preserved

The uploaded CIO Lite project already includes:

- Sign-in and user/session handling.
- PostgreSQL initialization and FHIR batch import/normalization.
- Population/batch scoping.
- A patient data explorer and read-only patient record views.
- Plain-English analytics through an LLM. The current flow drafts one SQL query per request.
- SQL inspection and read-only SQL validation/execution.
- Output tables, CSV download, saved SQL queries and case-ID drill-down.
- Terminology/code enrichment modes and reference-range functionality.
- Insurance/coverage and ExplanationOfBenefit data support in imported batches.

The new feature must be additive. Do not replace or regress existing free-form analytics, saved SQL queries, output, drill-down, import, patient explorer, authentication, read-only database access, terminology enrichment or population scoping.

The current saved-query model stores SQL (`saved_queries`). The new feature stores a structured template specification separately. Do not conflate the two.

## 3. User workflow and interface

### 3.1 Main entry point

Add an **Analytics Templates** entry point within the existing Analytics workspace. Keep the existing free-form AI analytics workflow available as a separate entry point.

### 3.2 Template library

The library should provide:
- Search by template name, question, clinical concept and category.
- Category filters.
- Template title, purpose, required data domains and a short example question.
- Template detail/preview before configuration.
- Clear availability status: ready, partially supported, or unavailable for the selected dataset.
- A distinction between curated system templates and user-created templates (sharing can be deferred).

### 3.3 Parameter configuration

After selecting a template, show only the parameters relevant to that template. Controls should be generated from the template parameter schema, not hand-coded separately for every template.

Expected control types:
- Clinical concept selectors (diagnosis, laboratory test, medication, procedure, immunization, allergy).
- Code-system-aware concept selector: show a human-readable display term; retain code, code system, display and version/mapping identity internally.
- Dataset-derived categorical selector (e.g. gender, encounter type, status, unit, payer category).
- Numeric range (e.g. age min/max, result min/max).
- Date range and relative period (e.g. last 30 days, 12 months, custom dates).
- Single/multi-select grouping fields.
- Statistical operation selector.
- Threshold, count and logical-condition controls.
- Optional inclusion/exclusion conditions.
- Explicit missing-data behavior where relevant.

Selectors must be populated from the active population/batch scope wherever possible. Do not offer values that do not exist in the selected dataset unless the template explicitly supports a controlled terminology search independent of local data.

### 3.4 Live previews

Display:
- **English question**: a deterministic rendering of the current structured specification.
- **SQL preview**: the compiled SQL, with parameter placeholders and a separate parameter-value display. Do not interpolate values into SQL text.
- Validation messages and data-support warnings.
- A clear distinction between a parameter change and a structural change.

Every control change updates the structured specification, English preview and SQL compilation. Normal parameter changes must not require an LLM call.

### 3.5 Run and results

Run the compiled query through the existing server-side read-only execution path and SQL guard. Use the existing Output surface for results. Preserve:
- CSV download for each result table.
- Existing output copy/save-query behavior where appropriate.
- Case-ID drill-down where the query shape supports it.
- Existing result limits and safeguards.
- Scope metadata (selected batch/population and as-of date).

Do not silently enable drill-down for a result that cannot safely map grouped output rows back to cases. Return a clear reason when unavailable.

## 4. Architecture

The template specification is the single source of truth. It feeds independent deterministic renderers:

```text
Dataset / selected population
          |
Dataset capability + concept discovery
          |
Analytics Template Library
          |
Selected template + parameter values
          |
Structured Analytics Specification (canonical JSON)
          |                         |
English Question Renderer      SQL Compiler
          |                         |
          +---- live previews ------+
                                    |
                          Validation / parameter binding
                                    |
                      Existing SQL guard + read-only DB
                                    |
                       Existing Output / CSV / drill-down
```

### 4.1 Components

1. **Template catalog** — metadata and definitions for available templates.
2. **Template specification** — typed, versioned JSON describing the analysis.
3. **Dataset capability service** — discovers available fields, concepts, code systems, categories, units, date coverage and counts for the selected scope.
4. **Parameter option service** — returns allowlisted options for a named parameter type; never accepts arbitrary SQL/table names from the browser.
5. **English renderer** — deterministic question generation from the specification.
6. **SQL compiler** — converts validated specifications into SQL and ordered parameter values.
7. **Validation layer** — checks template schema, parameter types, field availability, temporal semantics, joins, denominators and statistical requirements.
8. **Execution adapter** — sends only compiled SQL through existing query guard/read-only execution.
9. **Template persistence** — stores user-owned custom templates and versions separately from `saved_queries`.
10. **Future composition layer** — Lego blocks, patterns and optional LLM-assisted authoring converge on the same specification format.

### 4.2 Important design rule

Do not independently ask an LLM to rewrite the English question and SQL every time a user changes a parameter. That can cause the two previews to drift. Both must be rendered from the same canonical specification. LLM use is optional for authoring a new template or mapping free text to an existing template; the resulting draft must be validated and human-reviewed.

## 5. Canonical analytics specification

Use a versioned JSON contract. The exact schema may evolve, but the first implementation should cover the following shape:

```json
{
  "spec_version": "1.0",
  "template_id": "lab-distribution-by-demographics",
  "template_version": 1,
  "title": "Laboratory result distribution by demographics",
  "scope": {
    "population_source": "selected_batch",
    "batch_id": null,
    "as_of": "scope"
  },
  "population": {
    "cohort_type": "diagnosis",
    "concept": {
      "domain": "diagnosis",
      "system": "http://snomed.info/sct",
      "code": "44054006",
      "display": "Diabetes mellitus"
    },
    "include": [],
    "exclude": []
  },
  "parameters": {
    "age_min": 30,
    "age_max": 70,
    "period": {
      "kind": "relative",
      "value": 12,
      "unit": "month",
      "anchor": "scope_as_of"
    },
    "measure": {
      "domain": "observation",
      "system": "http://loinc.org",
      "code": "4548-4",
      "display": "Hemoglobin A1c"
    },
    "group_by": ["gender"],
    "statistic": ["count_distinct_patients", "mean", "median"]
  },
  "output": {
    "grain": "group",
    "include_case_drilldown": true,
    "visualization": ["table", "bar"]
  }
}
```

This is illustrative. Do not hard-code these codes or assume these concepts exist in every uploaded dataset. The actual selected concept must come from the scoped dataset or an explicitly supported terminology source.

### 5.1 Specification requirements

- `spec_version` and `template_version` are mandatory.
- Stable `template_id`; parameters have stable keys.
- Concepts preserve `domain`, `system`, `code`, `display`; preserve version/mapping metadata when available.
- Parameter values are typed and validated.
- The spec records population scope, date anchor, event semantics, output grain and drill-down capability.
- Unknown properties should be rejected or handled through explicit version migration, not silently ignored.
- Store a normalized canonical JSON representation for reproducibility.
- Do not store patient-level identifiers in template definitions.

## 6. English question renderer

The renderer uses template-owned sentence fragments and the current specification. Example:

Template:
> What is the distribution of **{measure}** among patients with **{diagnosis}**, aged **{age_min}–{age_max}**, during **{period}**, grouped by **{group_by}**?

With current selections:
> What is the distribution of HbA1c among patients with Diabetes mellitus, aged 30–70, during the last 12 months, grouped by gender?

Requirements:
- Deterministic output.
- Human-readable display terms, never raw codes unless no display exists.
- Correct singular/plural and date wording.
- Explicitly state the denominator/population where needed.
- State whether the unit of analysis is patients, records, encounters or events.
- Do not imply causality or clinical interpretation not encoded by the template.
- If a parameter is absent, render the correct general wording rather than `undefined` or an empty placeholder.

## 7. SQL compiler and execution contract

The compiler returns an object conceptually like:

```json
{
  "sql": "SELECT ... WHERE ... = $1 AND ... >= $2",
  "values": ["4548-4", 30],
  "mode": "v4",
  "title": "HbA1c distribution by gender",
  "drilldown": true,
  "spec_hash": "..."
}
```

The final contract should be aligned with existing `routes-custom.js`, `sql-guard.js` and read-only execution. Do not trust browser-provided SQL as the authoritative compiled query.

### 7.1 SQL rules

- Use PostgreSQL parameter placeholders (`$1`, `$2`, ...); pass values separately through `pg` query parameters.
- Never concatenate user-selected codes, dates, strings or numeric values into SQL.
- SQL identifiers and expression fragments must come from fixed server-side allowlists/compiler definitions.
- Do not accept arbitrary table names, column names, SQL snippets or function names from the browser.
- Continue to apply the existing SQL guard and read-only DB role.
- Respect existing population/batch scope and approved enrichment mode.
- Apply row limits and timeouts appropriate to the existing analytics service.
- Ensure the compiled query is compatible with the current scoped CTE views or a deliberately extended view contract.
- Avoid duplicate patient counts caused by one-to-many joins. Use explicit patient/event grain, `EXISTS`, pre-aggregation or deduplicated CTEs.
- Use explicit date anchors and timezone/date semantics.
- Return query metadata, columns, rows, scope and drill-down availability consistently with existing output.

### 7.2 Structural changes vs value changes

Both trigger recompilation, but they are different:
- **Value change:** age 30–70 becomes 40–80; selected diagnosis changes; period changes from 12 to 6 months.
- **Structural change:** mean becomes median; group by gender becomes group by age band; add a second diagnosis; change patient grain to event grain.

The compiler must handle both. The UI should not confuse a changed value with a changed analytical structure.

## 8. Dataset discovery and parameter options

Dataset discovery is scoped to the currently selected batch/population and must be inexpensive, bounded and safe.

### 8.1 Capability response

Return a server-generated capability description such as:
- available FHIR domains/tables;
- supported flattened columns;
- available date coverage by domain;
- available code systems;
- distinct diagnosis/observation/medication/procedure concepts (code + system + display if present);
- available categorical values (gender, encounter type, unit, status, etc.);
- numeric availability and observed ranges;
- JSON-backed fields only when explicitly inspected and safely supported;
- counts and warnings for missing/empty domains.

Do not claim a field is available just because it is part of the FHIR specification. Availability means it exists in this imported dataset and can be queried correctly.

### 8.2 Parameter options API

Use named, allowlisted endpoints or a single endpoint with a strict `option_type` enum, for example:
- `diagnosis-concepts`
- `observation-concepts`
- `medication-concepts`
- `procedure-concepts`
- `immunization-concepts`
- `gender-values`
- `encounter-types`
- `observation-units`
- `payer-types`
- `available-date-range`
- `available-grouping-fields`

The server determines the source query. Browser input must not select a raw SQL table or column.

### 8.3 Concept identity

Display the human-readable term in dropdowns. Store and submit the complete identity:
- code system URI;
- code;
- display;
- terminology/version metadata if available;
- source vs approved-enriched origin where relevant.

If the same code appears in different systems, it must remain distinguishable. Do not use display text alone as a key.

### 8.4 Capability honesty

Some attributes may be present only inside `json_content`; some may not be imported at all. The first version should prefer known normalized columns. JSON extraction should be added only for named, tested paths with type validation. Do not advertise unsupported fields such as CKD stage, facility, practitioner, mortality or outcomes unless the actual batch data and parser support them.

Absence of a recorded outcome is **unknown/not documented**, not a negative outcome.

## 9. Database design

### 9.1 Existing imported FHIR data model (baseline)

The uploaded `schema.js` creates a shared schema template for each imported batch. Actual imported tables are batch-suffixed, for example `fhir_patient_<batch>`.

Common columns on imported FHIR resource tables:
- `id SERIAL PRIMARY KEY`
- `fhir_resource_id VARCHAR(255) UNIQUE NOT NULL`
- `fhir_resource_type VARCHAR(50) NOT NULL`
- `patient_id VARCHAR(255) NOT NULL` (where applicable)
- resource-specific flattened fields
- `json_content JSONB`
- `imported_at TIMESTAMP DEFAULT NOW()`
- `ingestion_batch_id VARCHAR(255)`

Existing resource tables and principal flattened fields:

| Table family | Principal columns |
|---|---|
| `fhir_patient_<batch>` | `patient_id`, `gender`, `birth_date`, `address JSONB`, `json_content JSONB` |
| `fhir_encounter_<batch>` | `patient_id`, `encounter_type`, `start_date`, `end_date`, `json_content` |
| `fhir_observation_<batch>` | `patient_id`, `code`, `code_system`, `value NUMERIC`, `unit`, `effective_date`, `json_content` |
| `fhir_diagnosis_<batch>` | `patient_id`, `code`, `code_system`, `onset_date`, `json_content` |
| `fhir_procedure_<batch>` | `patient_id`, `code`, `performed_date`, `json_content` |
| `fhir_immunization_<batch>` | `patient_id`, `vaccine_code`, `occurrence_date`, `json_content` |
| `fhir_medication_<batch>` | `patient_id`, `medication_code`, `prescribed_date`, `json_content` |
| `fhir_allergy_<batch>` | `patient_id`, `substance`, `reaction`, `severity`, `json_content` |
| `fhir_coverage_<batch>` | includes patient, payer/plan, status and period fields; inspect exact `schema.js` before modifying |
| `fhir_eob_<batch>` | includes patient, encounter, claim/status/outcome, service date and financial amount fields; inspect exact `schema.js` before modifying |

Important: this is a summary of the uploaded code snapshot, not a substitute for the actual `schema.js`. Before a migration or SQL change, inspect the current checked-out repository and exact schema definitions.

### 9.2 Existing scoped query views

`custom-views.js` constructs CTEs over the selected batch scope:
- `p(patient_id, gender, birth_date, pj)` — one row per patient ID across selected batches.
- `dx(patient_id, code, code_system, onset_date, j)` — diagnoses/conditions.
- `ob(patient_id, code, code_system, value, unit, effective_date, j)` — observations.
- `rx(patient_id, code, prescribed_date, j)` — medications.
- `pr(patient_id, code, performed_date, j)` — procedures.
- `en(patient_id, cls, start_date, end_date, j)` — encounters.
- `al(patient_id, substance, reaction, severity, j)` — allergies.
- `im(patient_id, code, occurrence_date, j)` — immunizations.
- `cv(...)` — coverage.
- `cl(...)` — claims/ExplanationOfBenefit.
- `ref(d date)` — as-of date derived from the latest available clinical date.

The compiler should initially target this established scoped view contract. If it needs more fields, extend the view contract deliberately and test it. Preserve batch scope and the one-row-per-patient behavior of `p`.

### 9.3 Existing application tables

The current schema/startup also creates application tables including:
- `code_enrichment` — approved/proposed terminology enrichments.
- `app_settings` — application settings.
- `concept_overrides` — reviewed laboratory reference-range overrides.
- `messages` — existing application table.
- `saved_queries` — created by `routes-saved.js`, user-owned saved SQL (`user_id`, `title`, `mode`, `sql`, `created_at`).
- Authentication/user/session tables are created by the auth layer; inspect `auth.js` and startup path before changing them.

### 9.4 New template persistence tables (proposed)

Add these only through idempotent migrations/`CREATE TABLE IF NOT EXISTS`, following the repository's existing schema conventions. Exact migration placement must be decided after inspecting startup ordering and read-only grants.

#### `analytics_templates`

Purpose: store system and user-authored template definitions.

| Column | Type | Purpose |
|---|---|---|
| `id` | `BIGSERIAL PRIMARY KEY` | Internal ID |
| `template_key` | `TEXT NOT NULL` | Stable unique key |
| `owner_user_id` | `TEXT NULL` | Null for system templates; user ID for private templates |
| `visibility` | `TEXT NOT NULL` | `system` or `private` initially; future `shared` |
| `title` | `TEXT NOT NULL` | Display title |
| `description` | `TEXT NOT NULL DEFAULT ''` | Purpose and guidance |
| `category` | `TEXT NOT NULL` | Library category |
| `spec_version` | `TEXT NOT NULL` | Specification schema version |
| `template_version` | `INTEGER NOT NULL DEFAULT 1` | Template version |
| `definition` | `JSONB NOT NULL` | Parameter schema, English pattern, compiler key/config, output definition |
| `status` | `TEXT NOT NULL DEFAULT 'active'` | `draft`, `active`, `archived` |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation time |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Last update |

Constraints/indexes:
- Unique system key for system templates and unique owner/key for private templates (implementation may use partial unique indexes).
- Validate `visibility`, `status`, category and JSON shape in application code; use DB checks for simple enums.
- Never store patient IDs or result data in template definitions.

#### `analytics_template_runs` (optional for first release; add only if audit/reproducibility requires it)

| Column | Type | Purpose |
|---|---|---|
| `id` | `BIGSERIAL PRIMARY KEY` | Run ID |
| `user_id` | `TEXT NOT NULL` | Initiating user |
| `template_key` | `TEXT NOT NULL` | Template used |
| `template_version` | `INTEGER NOT NULL` | Version used |
| `spec_version` | `TEXT NOT NULL` | Specification version |
| `spec_snapshot` | `JSONB NOT NULL` | Exact parameter specification, no patient IDs |
| `scope_snapshot` | `JSONB NOT NULL` | Batch/scope metadata |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Run time |
| `status` | `TEXT NOT NULL` | `started`, `succeeded`, `failed` |
| `error_code` | `TEXT NULL` | Sanitized failure category |

Do not persist raw patient-level results in this table. Consider whether batch identifiers are sensitive in the deployment context. The run-history table can be deferred.

### 9.5 Read-only access

Template definitions are application metadata, not analytics source data. The read-only analytics DB role should not gain access to private templates, auth data, settings or run history. Confirm and preserve the current grant/revoke behavior in `db-readonly.sql` and `readonly.js`.

### 9.6 Do not create a second clinical data store

The template feature should use the existing imported FHIR batch tables and scoped views. Do not duplicate patient/clinical resources into new template-specific tables.

## 10. Clinical analytics Lego Block Library

The supplied proposal defines 25 broad families and 200+ potential blocks. This is the long-term vocabulary, not a requirement to implement every block in the first milestone.

### Family 1 — Population and cohort selection
All patients, selected patients, saved cohort, diagnosis/medication/investigation/procedure/encounter cohorts, admission/outpatient/emergency cohorts, first-diagnosis, incident/prevalent, disease-specific, multimorbidity, comorbidity, risk, outcome, follow-up/lost-to-follow-up, custom cohort, intersection, union, difference, exclusion, matched, dynamic and fixed cohorts.

### Family 2 — Demographics and patient characteristics
Age, age at diagnosis/encounter, age bands, gender/sex as recorded, geography, region/district, urban/rural where supported, ethnicity and other recorded demographic fields where appropriate, marital status, occupation, socioeconomic category, birth cohort, life stage, missing demographics and demographic completeness.

### Family 3 — Clinical concepts
Diagnosis/condition, disease category/family, primary/secondary diagnosis, comorbidity, symptom, clinical finding, laboratory test/panel/component, imaging, microbiology, molecular test, medication/class/ingredient/formulation, procedure, immunization, allergy, device, clinical status, encounter type, outcome, terminology concept, concept group/hierarchy and custom concept set.

### Family 4 — Clinical data attributes and values
Observation numeric/categorical/text/boolean value, quantity/unit, reference range, abnormal flag, positive/negative, high/low, severity, stage, grade, status, priority, dose/frequency/route/duration/quantity, encounter/onset/resolution/effective/recorded dates, author/practitioner, care setting, source, provenance and missing value.

### Family 5 — Logic and conditions
AND, OR, NOT, XOR, IF/THEN/ELSE, numeric comparisons, between, in/not-in list, text matching, exists/not-exists, at-least/at-most/exactly N, all/any/none, nested groups, threshold and constrained custom expression.

### Family 6 — Aggregation and statistics
Count, distinct count, sum, mean, median, mode, min/max, range, variance, standard deviation, percentiles/quartiles/IQR, proportion, percentage, rate, ratio, incidence, prevalence, confidence interval and other supported descriptive statistics.

### Family 7 — Distribution analysis
Frequency, value distribution, categorical distribution, numeric distribution, age/gender distribution, histogram, percentile distribution, normality assessment, outlier distribution and missing-value distribution.

### Family 8 — Grouping and stratification
Group by age/gender/diagnosis/medication/lab/encounter/time/geography/care setting/payer and combinations; stratify; pivot/cross-tab; top-N and other-category grouping.

### Family 9 — Temporal analysis
Date range, relative period, before/after, within interval, first/last event, time since diagnosis, time since last encounter, duration, follow-up interval, event count per period, calendar trends, moving averages and time-to-event where valid.

### Family 10 — Sequence and event analysis
Event ordering, first-to-second event, diagnosis-to-treatment interval, test-to-treatment interval, treatment sequence, event co-occurrence, repeated events, gaps, transitions and pathway step sequence.

### Family 11 — Multimorbidity and comorbidity
Disease pair, disease combinations, number of conditions, disease clusters, co-occurrence matrix, common comorbidities, condition order and multimorbidity strata.

### Family 12 — Laboratory analytics
Test frequency, value distribution, normal/abnormal, high/low, threshold bands, trends, first/last/peak/nadir, variability, test intervals, paired-test change, panel completeness, unit-aware analysis and reference-range-aware analysis.

### Family 13 — Medication analytics
Prescription frequency, medication prevalence, drug class, ingredient, dose/frequency/duration, medication combinations, polypharmacy, switching, initiation/discontinuation, persistence/refill proxies and medication-to-lab associations.

### Family 14 — Outcomes
Documented outcome counts, status transitions, resolution/remission/recurrence where explicitly recorded, admission/readmission, death only where reliably recorded, complications and outcome intervals. Missing outcome documentation must remain unknown.

### Family 15 — Comparative analytics
Cohort A vs B, before/after, age/gender strata, treatment groups, facility/region groups, absolute/relative difference, ratios, trend comparison and matched comparisons where supported.

### Family 16 — Longitudinal analytics
Patient-level timeline, repeated measurements, trajectory, baseline/follow-up, change from baseline, slope/trend, persistence, progression and patient-level summary.

### Family 17 — Risk and prediction
Risk-factor association, risk strata, threshold-based risk groups, simple validated scores and model evaluation. Prediction is a later, separately governed capability; do not imply causal inference or deploy clinical prediction without validation.

### Family 18 — Diagnostic analytics
Diagnostic frequency, positive/negative test distribution, sensitivity/specificity/PPV/NPV only when a valid reference standard and cohort definition exist, diagnostic delay and diagnostic concordance.

### Family 19 — Healthcare utilization
Encounter frequency, outpatient/inpatient/emergency use, admission duration, repeat visits, procedures, laboratory utilization, medication utilization and payer/claim utilization where data supports it.

### Family 20 — Care quality and pathway analytics
Documented process indicators, care-gap definitions, test completion, follow-up completion, treatment documentation, pathway step completion and time-to-step. Each indicator requires a versioned operational definition.

### Family 21 — Case-based analytics
Individual case timeline, case profile, compare cases, case similarity using explicit features, case cohorts, event sequence comparison and de-identified case summaries.

### Family 22 — Data quality
Completeness, validity, consistency, uniqueness, timeliness, code coverage, terminology mapping coverage, missingness by field, impossible values, duplicate resources, orphan references and batch-level quality reports.

### Family 23 — Statistical analysis
Descriptive statistics, confidence intervals, supported hypothesis tests, correlation and regression only after assumptions, data types and sample size are checked. Clearly label exploratory analyses and avoid overstating statistical inference.

### Family 24 — Visualization and output
Table, bar/stacked bar, line, histogram, box plot, scatter, heatmap, cross-tab, timeline, funnel, cohort flow, summary cards and export-ready tabular outputs. Visualization is selected from result type and user intent; do not generate misleading charts.

### Family 25 — Reuse, provenance and sharing
Save template, duplicate, version, import/export definition, tag, document assumptions, author/reviewer, source references, share/publish (future), and reproducible run metadata.

### 10.1 Three levels of reuse

Keep separate:
1. **Lego Block Library** — individual typed operations.
2. **Analytical Pattern Library** — tested combinations of blocks for recurring questions.
3. **Analytics Template Library** — ready-to-run user-facing questions with configurable parameters.

All three should converge on the same canonical analytics specification and compiler contract.

## 11. Initial template catalog (first usable release)

Start with a deliberately bounded set of templates using fields that the current schema and scoped views can support. Exact availability is dataset-dependent.

1. Patient count in selected population.
2. Patient demographic distribution by gender.
3. Age distribution of selected population.
4. Patient count by age band and gender.
5. Diagnosis frequency by code/system/display.
6. Patients with selected diagnosis.
7. Patients with two selected diagnoses (intersection).
8. Common co-occurring diagnoses (where coding coverage supports it).
9. Observation/test frequency by concept.
10. Selected laboratory test value distribution.
11. Selected laboratory test mean/median by gender or age band.
12. Abnormal/high/low result distribution only where validated reference-range/flag data is available.
13. Laboratory test trend over time.
14. Number of tests per patient in a period.
15. Medication frequency by medication code.
16. Procedure frequency.
17. Encounter count by encounter type and period.
18. Time since last encounter (only when encounter dates exist).
19. Immunization frequency by vaccine code.
20. Allergy distribution by substance/severity.
21. Coverage/payer distribution (when coverage exists).
22. Claims/EOB utilization and amounts (when EOB data exists and semantics are verified).
23. Missingness/completeness for supported demographic and clinical fields.
24. Dataset date coverage and resource counts.
25. Cohort A/B count comparison using explicit cohort definitions.

Each template must declare required domains/fields, optional parameters, output grain, aggregation, date semantics, drill-down compatibility and limitations. Do not mark a template ready if its prerequisites are absent.

## 12. Clinical and statistical correctness rules

Every template/compiler definition must make explicit:
- Unit of analysis: patient, resource, encounter, observation or event.
- Denominator: all scoped patients, eligible patients, patients with a documented record, or another defined population.
- Deduplication rules and one-to-many join handling.
- Index date and date anchor.
- Relative date window semantics.
- Inclusion/exclusion rules.
- Missingness semantics: missing is not negative; absent documentation is not proof of absence.
- Numeric units and conversions; never aggregate incompatible units.
- Reference-range provenance and whether a flag is clinician-reviewed, imported or demo-derived.
- Code system and concept identity.
- Sample-size and small-cell warnings where appropriate.
- Statistical assumptions and limitations.
- Drill-down behavior and whether it returns patient IDs or resource/case identifiers.

Do not imply that an association is causal. Do not infer CKD stage, mortality, facility, practitioner, disease status or treatment outcome unless the imported data actually contains a reliable supported representation.

## 13. Security, privacy and operational constraints

- Use the existing authentication and authorization model.
- Template records are owner-scoped for private templates; system templates are read-only to ordinary users.
- Parameter-option endpoints require authentication and must respect selected population scope.
- No patient-level data or patient IDs are sent to the LLM for this feature.
- Do not log raw clinical values or patient identifiers unnecessarily.
- Use the existing read-only database role and SQL guard.
- Parameterize values; allowlist SQL structure.
- Apply request limits, row limits and query timeouts.
- Validate all imported dataset labels before displaying them; escape UI output.
- Avoid exposing private template definitions across users.
- Keep prototype-only / non-clinical-use warnings until separately validated and governed.

## 14. Testing and acceptance criteria

A template is complete only when all applicable criteria pass:

1. It appears in the library with accurate description and prerequisites.
2. It loads a valid, versioned structured specification.
3. Each parameter control has correct type, defaults, validation and dataset-derived options.
4. Changing each parameter updates the canonical spec.
5. The English preview changes correctly and remains faithful to the spec.
6. SQL recompiles deterministically and uses placeholders for values.
7. The parameter values are bound separately; no user value is interpolated into SQL.
8. The compiled SQL passes existing guard/read-only checks.
9. It runs correctly against at least one representative synthetic/imported dataset.
10. Results have correct grain, denominator and deduplication.
11. Missing/unsupported fields are handled explicitly.
12. CSV export works through existing Output.
13. Drill-down works where declared, or a clear unavailable reason is shown.
14. Existing free-form analytics and saved SQL query workflows remain functional.
15. Automated tests cover valid, invalid, empty-domain and multi-batch cases.

### Definition of done for the feature

A user can choose an initial template, configure its dataset-derived values, see English and SQL update together, run it safely, and obtain results in the existing Output interface with CSV and supported drill-down. The feature has tests and documented limitations.

## 15. Delivery phases

### Phase 0 — Repository reconnaissance and contract
Confirm current source files, startup/migration conventions, route registration, front-end navigation, SQL guard contract, read-only grants, scoped views, and test approach. Record actual facts from the checked-out repo before editing.

### Phase 1 — Specification and validation foundation
Define JSON schema/versioning, parameter types, template definition format, validation errors, deterministic English renderer and compiler interface. No UI expansion until the contract is stable.

### Phase 2 — Dataset capability and options
Implement scoped capability discovery and allowlisted concept/value option APIs. Confirm code/system/display identity and multi-batch behavior.

### Phase 3 — Compiler and safe execution
Implement server-side compilers for a small initial set of template families. Bind parameters separately, preserve SQL guard/read-only execution, scope, limits and drill-down compatibility.

### Phase 4 — Template catalog and UI
Add template library, search/category, parameter controls generated from schema, live English/SQL previews, validation and run action.

### Phase 5 — Persistence and output integration
Add private custom-template persistence, save/duplicate/edit and version handling. Integrate existing Output/CSV/drill-down. Keep saved SQL queries separate.

### Phase 6 — Initial catalog expansion
Implement the initial templates in small tested groups, prioritized by existing normalized fields.

### Phase 7 — Quality and robustness
Test empty domains, sparse data, multi-batch data, duplicate resources, mixed code systems, missing dates, invalid values, unsupported fields, large result sets and query errors. Add data-quality templates.

### Phase 8 — Advanced composition (later)
Typed Lego blocks, analytical patterns, visual composition, template import/export, shared marketplace templates and LLM-assisted authoring. All must emit the same canonical specification.

## 16. Explicit non-goals for the first milestone

- Replacing the existing AI free-form SQL analytics.
- Rebuilding the FHIR importer or clinical data schema.
- Implementing all 200+ Lego blocks.
- Arbitrary user-authored SQL fragments inside templates.
- Automatic clinical diagnosis or treatment recommendations.
- Unvalidated prediction/causal inference.
- Public template marketplace or cross-user sharing.
- Treating every FHIR element as available without dataset capability checks.
- Rewriting the existing Output, CSV or drill-down systems unless a concrete integration gap requires a minimal extension.

## 17. Working protocol for implementation

Use `TASK_TRACKER.md` as the execution queue.

When the user says **“do next”**:
1. Read this plan and the current tracker.
2. Identify the first unchecked task only.
3. Inspect the current repository files relevant to that task; never assume the repository still matches this uploaded snapshot.
4. Implement only that one task. If it is larger than one focused change, split it into smaller tracker tasks before proceeding.
5. Run the task's stated checks.
6. Update the tracker: mark the task complete, record files changed and verification, and append it to the completed log.
7. Do not begin the next task in the same turn.
8. Report exact changes, tests run, outcomes, blockers and the next task ID.

If a task is blocked by a missing prerequisite, do not skip ahead silently. Record the blocker and ask for the minimum necessary input or split/reorder the tracker transparently.

## 18. Source-of-truth notes

- The uploaded repository snapshot is the baseline only. The current working repository supplied during implementation takes precedence after inspection.
- Existing database schema details in this document are summaries. The current `schema.js`, importer, `custom-views.js`, `db-readonly.sql`, `readonly.js`, auth and route registration are authoritative for implementation.
- The supplied Lego Block Library text is the source for the 25-family taxonomy and broad functional scope.
- Any new schema or API proposed here is a design proposal, not a claim that it already exists.
