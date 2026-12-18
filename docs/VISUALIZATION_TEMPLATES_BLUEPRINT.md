# Visualization templates blueprint

Catalogue of 309 proposed visualization templates in 19 categories (S, nos. 271-309, added 2026-12-18). It is a build list, **not** a list of what exists. How to build them: PLAN.md "Visualization templates". Task order: TRACKER.md.

"Chart" is the intended display. The renderer family that draws it is chosen in each definition.

| Category | Name | Numbers | Tracker task |
|---|---|---|---|
| A | Population and demographic visualizations | 1-12 | V07 |
| B | Diagnosis visualizations | 13-24 | V08 |
| C | Laboratory and observation visualizations | 25-44 | V09, V10 |
| D | Medication and treatment visualizations | 45-56 | V11 |
| E | Procedures, immunizations and encounters | 57-70 | V12 |
| F | Patient-level longitudinal visualizations | 71-85 | V13, V14 |
| G | Cohort comparison visualizations | 86-103 | V15, V16 |
| H | Temporal and trend visualizations | 104-120 | V17, V18 |
| I | Clinical correlation and relationship visualizations | 121-135 | V19 |
| J | Pathway and care-process visualizations | 136-150 | V20, V21 |
| K | Data quality and integrity visualizations | 151-165 | V22 |
| L | Insurance, claims and resource utilization | 166-175 | V23 |
| M | Disease progression and clinical state visualizations | 176-190 | Later |
| N | Population health visualizations | 191-205 | V24 |
| O | Advanced statistical visualizations | 206-225 | Later |
| P | Clinical research and evidence visualization | 226-240 | Later |
| Q | Clinical knowledge and connectome visualizations | 241-255 | Later |
| R | Executive and clinical intelligence dashboards | 256-270 | V25 |
| S | Distribution heatmaps and cross-links | 271-309 | S03, V26-V32 |

## A. Population and demographic visualizations

| No. | Template | Chart |
|---|---|---|
| 1 | Total patient count | KPI card |
| 2 | Patient count by gender | Pie / donut |
| 3 | Patient age distribution | Histogram |
| 4 | Age-group distribution | Bar chart |
| 5 | Age group by gender | Grouped bar |
| 6 | Gender proportion | 100% stacked bar |
| 7 | Patient demographic summary | Dashboard cards |
| 8 | Patient age pyramid | Population pyramid |
| 9 | Patient distribution by birth year | Column chart |
| 10 | Population composition | Treemap |
| 11 | Demographic data completeness | Horizontal bar |
| 12 | Patient distribution by selected demographic dimensions | Multidimensional chart |

## B. Diagnosis visualizations

| No. | Template | Chart |
|---|---|---|
| 13 | Most common diagnoses | Horizontal bar |
| 14 | Diagnosis frequency | Column chart |
| 15 | Diagnosis prevalence | KPI + bar |
| 16 | Diagnosis distribution by gender | Stacked bar |
| 17 | Diagnosis distribution by age group | Heatmap |
| 18 | Diagnosis distribution by age and gender | Grouped bar |
| 19 | Diagnosis proportion | Donut |
| 20 | Diagnosis rank distribution | Ranked bar |
| 21 | Diagnosis frequency over time | Line |
| 22 | Diagnosis onset distribution | Histogram |
| 23 | Diagnosis count per patient | Histogram |
| 24 | Diagnosis data completeness | Bar chart |

## C. Laboratory and observation visualizations

| No. | Template | Chart |
|---|---|---|
| 25 | Test result distribution | Histogram |
| 26 | Test result frequency | Bar chart |
| 27 | Test mean and median | KPI cards |
| 28 | Test result over time | Line |
| 29 | Test result by patient | Multi-line |
| 30 | Test result by gender | Box plot |
| 31 | Test result by age group | Box plot |
| 32 | Normal / high / low distribution | Stacked bar |
| 33 | Abnormal result proportion | Donut |
| 34 | Test result percentile distribution | Box plot |
| 35 | Test result range | Range plot |
| 36 | Test result density | Density plot |
| 37 | Test result frequency over time | Area chart |
| 38 | Test ordering frequency | Column chart |
| 39 | Test results by diagnosis | Box plot |
| 40 | Test results by encounter type | Grouped bar |
| 41 | Multiple tests comparison | Small multiples |
| 42 | Test result correlation | Scatter plot |
| 43 | Test result versus reference range | Bullet chart |
| 44 | Test result completeness | Heatmap |

## D. Medication and treatment visualizations

| No. | Template | Chart |
|---|---|---|
| 45 | Most common medications | Horizontal bar |
| 46 | Medication distribution | Donut |
| 47 | Medication frequency over time | Line |
| 48 | Medication duration distribution | Histogram |
| 49 | Medication combinations | Network graph |
| 50 | Medication by diagnosis | Stacked bar |
| 51 | Medication by age group | Grouped bar |
| 52 | Medication by gender | Stacked bar |
| 53 | Medication initiation timeline | Timeline |
| 54 | Medication records per patient | Histogram |
| 55 | Medication and diagnosis relationship | Sankey |
| 56 | Medication data completeness | Bar chart |

## E. Procedures, immunizations and encounters

| No. | Template | Chart |
|---|---|---|
| 57 | Encounter type distribution | Donut |
| 58 | Encounter frequency over time | Line |
| 59 | Encounters per patient | Histogram |
| 60 | Time since last encounter | Histogram |
| 61 | Encounter duration distribution | Box plot |
| 62 | Length of stay | Histogram |
| 63 | Procedure frequency | Bar |
| 64 | Procedure trend | Line |
| 65 | Procedure by diagnosis | Stacked bar |
| 66 | Immunization coverage | Bar |
| 67 | Immunization frequency over time | Line |
| 68 | Repeat visit distribution | Histogram |
| 69 | Encounter distribution by diagnosis | Treemap |
| 70 | Patient encounter timeline | Timeline |

## F. Patient-level longitudinal visualizations

| No. | Template | Chart |
|---|---|---|
| 71 | Individual patient clinical timeline | Interactive timeline |
| 72 | Patient laboratory trajectory | Line chart |
| 73 | Multiple laboratory trajectories | Multi-line |
| 74 | Patient diagnosis timeline | Timeline |
| 75 | Patient medication timeline | Timeline |
| 76 | Patient encounter timeline | Timeline |
| 77 | Patient clinical event sequence | Event stream |
| 78 | First versus latest test result | Slope chart |
| 79 | Patient test result change | Waterfall |
| 80 | Patient clinical parameter dashboard | Small multiples |
| 81 | Patient abnormal result timeline | Annotated timeline |
| 82 | Patient clinical profile | Radar chart |
| 83 | Patient disease progression map | State transition |
| 84 | Patient treatment history | Treatment timeline |
| 85 | Patient multi-domain overview | Clinical dashboard |

## G. Cohort comparison visualizations

| No. | Template | Chart |
|---|---|---|
| 86 | Cohort size comparison | KPI cards |
| 87 | Demographic comparison | Grouped bar |
| 88 | Age distribution comparison | Overlapping histograms |
| 89 | Diagnosis prevalence comparison | Grouped bar |
| 90 | Laboratory mean comparison | Dot plot |
| 91 | Laboratory distribution comparison | Box plots |
| 92 | Abnormal test proportion comparison | 100% stacked bar |
| 93 | Medication utilization comparison | Grouped bar |
| 94 | Encounter utilization comparison | Grouped bar |
| 95 | Procedure utilization comparison | Grouped bar |
| 96 | Diagnosis composition comparison | Stacked bar |
| 97 | Cohort trend comparison | Multi-line |
| 98 | Cohort outcome trajectory | Multi-line |
| 99 | Cohort demographic profile comparison | Radar |
| 100 | Cohort data completeness comparison | Heatmap |
| 101 | Cohort characteristic matrix | Heatmap |
| 102 | Cohort overlap | Venn / UpSet plot |
| 103 | Cohort distribution across multiple dimensions | Parallel coordinates |

## H. Temporal and trend visualizations

| No. | Template | Chart |
|---|---|---|
| 104 | Monthly patient activity | Line |
| 105 | Monthly diagnosis trends | Multi-line |
| 106 | Seasonal diagnosis distribution | Seasonal plot |
| 107 | Weekly encounter trends | Line |
| 108 | Monthly medication trends | Area |
| 109 | Procedure trends | Line |
| 110 | Laboratory testing trends | Line |
| 111 | Abnormal result trends | Line |
| 112 | Diagnosis onset timeline | Timeline |
| 113 | Time between clinical events | Distribution plot |
| 114 | First diagnosis to treatment interval | Box plot |
| 115 | Diagnosis-to-test-to-treatment sequence | Funnel |
| 116 | Event frequency by weekday and hour | Calendar heatmap |
| 117 | Clinical activity calendar | Calendar heatmap |
| 118 | Rolling average clinical trends | Smoothed line |
| 119 | Before-and-after period comparison | Slope chart |
| 120 | Cumulative event progression | Cumulative area |

## I. Clinical correlation and relationship visualizations

| No. | Template | Chart |
|---|---|---|
| 121 | Diagnosis co-occurrence matrix | Heatmap |
| 122 | Diagnosis relationship network | Network graph |
| 123 | Diagnosis-medication relationship | Bipartite graph |
| 124 | Diagnosis-test relationship | Bipartite graph |
| 125 | Diagnosis-procedure relationship | Network graph |
| 126 | Medication combination network | Network graph |
| 127 | Laboratory correlation matrix | Correlation heatmap |
| 128 | Multi-variable clinical correlation | Scatter matrix |
| 129 | Age versus clinical parameter | Scatter |
| 130 | Clinical parameter versus another parameter | Scatter |
| 131 | Diagnosis association matrix | Heatmap |
| 132 | Multimorbidity distribution | UpSet plot |
| 133 | Clinical variable relationship map | Network graph |
| 134 | Patient similarity map | Similarity network |
| 135 | Clinical feature clustering | Cluster heatmap |

## J. Pathway and care-process visualizations

| No. | Template | Chart |
|---|---|---|
| 136 | Clinical pathway completion | Funnel |
| 137 | Diagnosis-to-test-to-medication pathway | Sankey |
| 138 | Care pathway flow | Sankey |
| 139 | Patient journey map | Journey diagram |
| 140 | Encounter sequence patterns | Sequence diagram |
| 141 | Treatment transitions | Sankey |
| 142 | Diagnosis transition patterns | State transition |
| 143 | Follow-up adherence distribution | Bar |
| 144 | Overdue testing distribution | Bar |
| 145 | Care gap distribution | Heatmap |
| 146 | Clinical pathway time intervals | Box plot |
| 147 | Care process bottleneck visualization | Funnel |
| 148 | Treatment pathway comparison | Sankey |
| 149 | Pathway completion by cohort | Stacked bar |
| 150 | Care cascade | Funnel |

## K. Data quality and integrity visualizations

| No. | Template | Chart |
|---|---|---|
| 151 | Missing data by field | Bar |
| 152 | Missingness matrix | Heatmap |
| 153 | Missingness by patient | Heatmap |
| 154 | Data availability over time | Timeline |
| 155 | Data completeness by domain | Radar |
| 156 | Records by resource type | Treemap |
| 157 | Duplicate record distribution | Bar |
| 158 | Data anomalies distribution | Histogram |
| 159 | Unit inconsistencies | Bar |
| 160 | Date coverage by resource | Timeline |
| 161 | Code enrichment coverage | Progress chart |
| 162 | Terminology mapping coverage | Stacked bar |
| 163 | Data quality score distribution | Histogram |
| 164 | Data quality comparison between batches | Grouped bar |
| 165 | Data provenance distribution | Sankey |

## L. Insurance, claims and resource utilization

| No. | Template | Chart |
|---|---|---|
| 166 | Payer distribution | Donut |
| 167 | Claim volume over time | Line |
| 168 | Claim amount distribution | Histogram |
| 169 | Claim amounts by payer | Box plot |
| 170 | Claims by type | Stacked bar |
| 171 | Patient utilization profile | Radar |
| 172 | Encounter utilization by cohort | Grouped bar |
| 173 | Resource utilization over time | Area |
| 174 | Cost distribution by diagnosis | Box plot |
| 175 | Cost distribution by encounter type | Box plot |

## M. Disease progression and clinical state visualizations

| No. | Template | Chart |
|---|---|---|
| 176 | Disease progression stages | State transition diagram |
| 177 | Patient disease trajectory | Trajectory plot |
| 178 | Disease progression by cohort | Multi-trajectory |
| 179 | First-to-last clinical state change | Alluvial diagram |
| 180 | Clinical deterioration patterns | Trajectory plot |
| 181 | Clinical recovery patterns | Trajectory plot |
| 182 | Multi-parameter progression | Parallel coordinates |
| 183 | Clinical phenotype distribution | Radar / cluster plot |
| 184 | Disease severity distribution | Stacked bar |
| 185 | Disease progression by age | Heatmap |
| 186 | Disease progression by gender | Grouped trajectory |
| 187 | Time spent in clinical states | State occupancy plot |
| 188 | Clinical state transitions | Transition matrix |
| 189 | Patient trajectory clustering | Cluster plot |
| 190 | Disease pathway deviation | Pathway comparison |

## N. Population health visualizations

| No. | Template | Chart |
|---|---|---|
| 191 | Population disease burden | Treemap |
| 192 | Disease burden by age and gender | Heatmap |
| 193 | Multimorbidity burden | Stacked bar |
| 194 | Population risk-factor distribution | Radar |
| 195 | Population abnormal laboratory burden | Heatmap |
| 196 | Population clinical profile | Dashboard |
| 197 | Disease co-occurrence landscape | Network |
| 198 | Disease burden trends | Area |
| 199 | Population care-gap map | Heatmap |
| 200 | Population treatment coverage | Stacked bar |
| 201 | Population follow-up status | Funnel |
| 202 | Population clinical trajectory | Trajectory plot |
| 203 | Population stratification | Cluster map |
| 204 | Population subgroup comparison | Small multiples |
| 205 | Disease and demographic association | Mosaic plot |

## O. Advanced statistical visualizations

| No. | Template | Chart |
|---|---|---|
| 206 | Kaplan-Meier survival curve | Survival plot |
| 207 | Survival curve by cohort | Comparative survival plot |
| 208 | Hazard ratio visualization | Forest plot |
| 209 | Odds ratio visualization | Forest plot |
| 210 | Relative risk visualization | Forest plot |
| 211 | Confidence interval comparison | Error-bar plot |
| 212 | Meta-analysis results | Forest plot |
| 213 | Funnel plot | Funnel plot |
| 214 | ROC curve | ROC |
| 215 | Precision-recall curve | PR curve |
| 216 | Calibration plot | Calibration curve |
| 217 | Decision curve analysis | Decision curve |
| 218 | Risk distribution | Density plot |
| 219 | Statistical significance matrix | Heatmap |
| 220 | Effect size comparison | Forest plot |
| 221 | Regression coefficient visualization | Coefficient plot |
| 222 | Residual distribution | Diagnostic plots |
| 223 | Model performance comparison | Multi-metric chart |
| 224 | Sensitivity analysis visualization | Tornado plot |
| 225 | Missing-data sensitivity comparison | Small multiples |

## P. Clinical research and evidence visualization

| No. | Template | Chart |
|---|---|---|
| 226 | Research question population distribution | Dashboard |
| 227 | Inclusion and exclusion flow | CONSORT-style flow |
| 228 | Study cohort baseline characteristics | Table + plot |
| 229 | Study outcome distribution | Bar / density |
| 230 | Exposure-outcome relationship | Scatter / forest |
| 231 | Treatment outcome comparison | Forest plot |
| 232 | Subgroup effect comparison | Forest plot |
| 233 | Study endpoint timeline | Timeline |
| 234 | Research evidence landscape | Evidence map |
| 235 | Research variable relationship | Network |
| 236 | Literature evidence by clinical concept | Treemap |
| 237 | Evidence strength distribution | Evidence matrix |
| 238 | Research result comparison | Small multiples |
| 239 | Research hypothesis visualization | Relationship diagram |
| 240 | Study population selection funnel | Flow diagram |

## Q. Clinical knowledge and connectome visualizations

| No. | Template | Chart |
|---|---|---|
| 241 | Clinical concept network | Knowledge graph |
| 242 | Disease-symptom relationship | Network |
| 243 | Disease-test relationship | Network |
| 244 | Disease-medication relationship | Network |
| 245 | Disease-procedure relationship | Network |
| 246 | Symptom-to-diagnosis pathways | Directed graph |
| 247 | Clinical concept hierarchy | Tree |
| 248 | Clinical knowledge dependency map | Directed graph |
| 249 | Clinical case relationship map | Network |
| 250 | Case similarity landscape | Embedding map |
| 251 | Clinical pathway knowledge map | Network |
| 252 | Clinical evidence-to-recommendation map | Knowledge graph |
| 253 | Patient-to-cohort-to-population relationship | Hierarchical graph |
| 254 | Clinical context map | Interactive knowledge graph |
| 255 | Clinical intelligence connectome | Multilayer network |

## R. Executive and clinical intelligence dashboards

| No. | Template | Chart |
|---|---|---|
| 256 | Population overview dashboard | Multi-panel |
| 257 | Disease intelligence dashboard | Multi-panel |
| 258 | Laboratory intelligence dashboard | Multi-panel |
| 259 | Medication intelligence dashboard | Multi-panel |
| 260 | Clinical quality dashboard | Multi-panel |
| 261 | Cohort comparison dashboard | Multi-panel |
| 262 | Patient-level intelligence dashboard | Multi-panel |
| 263 | Hospital utilization dashboard | Multi-panel |
| 264 | Data quality dashboard | Multi-panel |
| 265 | Research intelligence dashboard | Multi-panel |
| 266 | Disease surveillance dashboard | Multi-panel |
| 267 | Longitudinal population dashboard | Multi-panel |
| 268 | Clinical pathway dashboard | Multi-panel |
| 269 | Clinical intelligence executive dashboard | Configurable dashboard |
| 270 | AI-generated insight visualization dashboard | Dynamic dashboard |

## S. Distribution heatmaps and cross-links

Design: PLAN.md "Distribution heatmaps and cross-links". "Most common N" means the N items recorded for the most patients.

### S1. Distribution of every item (heatmap: items by a split)

| No. | Template | Chart |
|---|---|---|
| 271 | Diagnosis and condition distribution | Heatmap |
| 272 | Observation distribution | Heatmap |
| 273 | Lab test distribution | Heatmap |
| 274 | Vital sign distribution | Heatmap |
| 275 | Medication distribution | Heatmap |
| 276 | Procedure distribution | Heatmap |
| 277 | Immunization distribution | Heatmap |
| 278 | Allergy distribution | Heatmap |
| 279 | Encounter type distribution | Heatmap |
| 280 | Lab test result status distribution (below, within, above range) | Heatmap |

### S2. For one item, all of another kind (ranked bar)

| No. | Template | Chart |
|---|---|---|
| 281 | For one diagnosis, all tests | Bar |
| 282 | For one diagnosis, all medications | Bar |
| 283 | For one diagnosis, all procedures | Bar |
| 284 | For one diagnosis, all other diagnoses | Bar |
| 285 | For one diagnosis, all encounter types | Bar |
| 286 | For one test, all diagnoses | Bar |
| 287 | For one test, all medications | Bar |
| 288 | For one test, all procedures | Bar |
| 289 | For one test, all other tests | Bar |
| 290 | For one medication, all diagnoses | Bar |
| 291 | For one medication, all tests | Bar |
| 292 | For one medication, all procedures | Bar |
| 293 | For one medication, all other medications | Bar |
| 294 | For one procedure, all diagnoses | Bar |
| 295 | For one procedure, all medications | Bar |
| 296 | For one procedure, all tests | Bar |
| 297 | For one procedure, all other procedures | Bar |

### S3. For one item, related items by age, gender or year (heatmap)

| No. | Template | Chart |
|---|---|---|
| 298 | One diagnosis: related items by split | Heatmap |
| 299 | One test: related items by split | Heatmap |
| 300 | One medication: related items by split | Heatmap |
| 301 | One procedure: related items by split | Heatmap |

### S4. Whole matrices of two kinds (heatmap)

| No. | Template | Chart |
|---|---|---|
| 302 | Diagnosis by test matrix | Heatmap |
| 303 | Diagnosis by medication matrix | Heatmap |
| 304 | Diagnosis by procedure matrix | Heatmap |
| 305 | Test by medication matrix | Heatmap |
| 306 | Test by procedure matrix | Heatmap |
| 307 | Medication by procedure matrix | Heatmap |
| 308 | Diagnosis to first test, median days | Heatmap |
| 309 | Diagnosis to first medication, median days | Heatmap |
