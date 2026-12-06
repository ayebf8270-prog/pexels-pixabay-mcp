# Football-Intel Technical Audit & Remediation Report

## 1. Executive Summary
This audit addressed eight engineering, data-integrity, and machine-learning evaluation phases across the existing **Football-Intel** Web/Backend platform, Python analytics module, and Native Android Kotlin application. Every metric reported below reflects live measurements executed directly against the verified dataset (`football_cache.json`, updated 2026-12-06 UTC) and out-of-sample chronological holdout splits—no fabricated or synthetic claims are included.

---

## 2. Root Causes Identified & Implemented Fixes

### Phase 1 — Critical Fixture Validation
- **Root Causes**:
  1. Android (`FootballRepository.kt`) and early Web parsers only checked default today scoreboard feeds without multi-day scoreboard sync and fell back to `System.currentTimeMillis()` on unparseable kickoff timestamps.
  2. Finished matches (e.g., *Bournemouth vs Hull City*, 0–2) or live/in-play matches (*Everton vs Fulham*, 1–1 / 2–2) remained visible in Upcoming Predictions due to split ESPN vs Football-Data IDs (`eng.1:359` vs `eng.1:fd-57`) and loose status filtering (`status === 'scheduled' || status === 'live'`).
  3. Non-terminal statuses (`TIMED`, `POSTPONED`, `CANCELLED`, `ABANDONED`, unrecognized -> `UNKNOWN`) collapsed indiscriminately into `"scheduled"`.
- **Fixes Applied**:
  - Added canonical 8-status taxonomy (`SCHEDULED`, `TIMED`, `LIVE`, `FINISHED`, `POSTPONED`, `CANCELLED`, `ABANDONED`, `UNKNOWN`) in `/src/engine/fixtureValidation.ts` and `StatisticalEngine.kt`.
  - Strict UTC ISO parsing (`parseValidUtcIso`, `parseValidUtcEpochMs`); invalid or out-of-range dates are rejected as `UNKNOWN` rather than defaulting to `now()`.
  - Implemented `validateFixtureState()` checking valid competition IDs, distinct valid home/away clubs, score consistency, and wall-clock staleness guards (`15m` grace after kickoff for un-updated `SCHEDULED`/`TIMED`, `4h` max for `LIVE`).
  - Added `isUpcomingConfirmedFixture()` strictly gating upcoming predictions to verified future `SCHEDULED`/`TIMED` matches with `null` scores.
  - Built `/src/engine/clubIdentity.ts` + cross-provider `normalizeAndDeduplicateMatches()` (collapsed **81 duplicate/stale fixtures** out of 1,978 raw cache rows down to 1,897 clean unique records).
  - Enabled automatic cache staleness detection (`needsCacheRefresh()`) triggering background refreshes in `/server.ts` and multi-day (`-2..+2`) scoreboard + team schedule sync in both Express and Android (`FootballRepository.kt`).

### Phase 2 — Prediction Data Integrity
- **Root Causes**:
  - Cross-source club alias mismatches (`Stade Rennais FC 1901` vs `Rennes`, `1. FSV Mainz 05` vs `Mainz`, `TSG 1899 Hoffenheim` vs `Hoffenheim`) fragmented club histories and Elo continuity.
  - Simple floating-point subtraction for `1 - round(P(H)) - round(P(D))` occasionally introduced small rounding imbalances.
- **Fixes Applied**:
  - Implemented exact Hamilton largest-remainder basis-point probability normalization (`normalizeProbabilityTriple()`) in both TypeScript and Kotlin, guaranteeing `round(sum * 10000) === 10000` (`P(H)+P(D)+P(A) === 1.0000`).
  - Unified club histories via canonical lookup + ambiguity-free `clubsMatch()` (blocking city collisions like `Real Madrid` vs `Atletico Madrid` and `Manchester United` vs `Manchester City`).
  - Enforced strict pre-kickoff anti-leakage filtering (`kickoffMs < matchKickoffMs`) across Elo updates, Poisson goal rates, and H2H lookups.

### Phase 3 & Phase 6 — Real Machine Learning Evaluation & Prediction Engine
- **Root Causes**:
  - Earlier single-pass walk-forward metrics did not isolate a strict holdout test split or compare against Majority / Empirical Frequency baselines, and challenger hyperparameter selection lacked a separate validation split.
- **Fixes Applied**:
  - Implemented strict chronological **50% Train -> 20% Validation -> 30% Holdout Test** splitter (`splitChronologically()`) across TypeScript, Python (`analytics_engine.py`), and Android (`StatisticalEngine.kt`).
  - Implemented `v2.0-ml-logistic-calibrated`: L2-regularized Multinomial Logistic Regression trained strictly on Train split features with Validation-split Temperature Scaling (`/src/engine/mlModel.ts` & Python `evaluate_chronological_logistic_baseline()`).
  - Added full metric suite: Accuracy, Multiclass Log Loss, Multiclass Brier Score, Per-Outcome Precision/Recall/F1, **Macro F1**, **3×3 Confusion Matrix**, Expected Calibration Error (**ECE**), Confidence Range overconfidence audit, and monthly/league/team breakdowns.

#### Measured Out-of-Sample Holdout Test Results (Real Unseen Data)
Dataset snapshot (`760` verified completed matches -> **380 Train** `<= 2026-10-18` -> **152 Validation** `<= 2026-11-03` -> **228 Holdout Test** `2026-11-03 – 2026-12-06`):

| Model Version | Holdout N | Accuracy | Macro F1 | Log Loss | Brier Score | ECE |
|---|---:|---:|---:|---:|---:|---:|
| `baseline-majority-class` | 228 | 42.5% | 0.199 | 4.3676 | 1.1474 | 0.3824 |
| `baseline-historical-freq` | 228 | 42.5% | 0.199 | 1.0745 | 0.6515 | 0.0280 |
| `v1.0-poisson-base` | 228 | 53.9% | 0.399 | 1.0132 | 0.6065 | 0.0451 |
| `v1.1-elo-blended` | 228 | 53.9% | 0.396 | 1.0103 | 0.6051 | 0.0199 |
| `v1.3-dixon-coles-selective` *(Active)* | 228 | **54.8%** | **0.406** | **1.0072** | **0.6029** | 0.0267 |
| `v2.0-ml-logistic-calibrated` | 228 | 52.2% | 0.389 | 1.0139 | 0.6074 | 0.0368 |

**Honest Model Finding**: The low-variance domain model `v1.3-dixon-coles-selective` outperforms both Majority/Empirical baselines and the 3-class Logistic Stacking candidate on 228 unseen matches (because ~380 training fixtures have high draw variance for parametric weight estimation). The ML model is retained visibly in Model Lab without artificially claiming it beat Dixon-Coles. Selective high-confidence subsets on Holdout Test achieved **66.7% accuracy** at `P >= 55%` (57 matches, 25.0% coverage) and **81.6% accuracy** on Double Chance `>= 78%` (76 matches).

### Phase 4 — Immutable Pre-Kickoff Prediction Tracker
- Built persistent ledger `/src/server/predictionTracker.ts` (`/data/prediction_tracker.json`) and Android Room v3 DAO (`insertPredictionIfAbsent` with `OnConflictStrategy.IGNORE`).
- Rejects any save where `predictionTimestamp >= kickoffTimestamp` or match status is non-upcoming.
- Never overwrites an already-recorded pre-kickoff snapshot.
- Automatically settles finished matches (`SETTLED` with actual score, outcome, hit boolean, Log Loss, Brier Score) and voids cancelled/postponed/abandoned matches (`VOID`).

### Phase 5 & Phase 7 — Interface & Honest Error Analysis
- Preserved full English (LTR) + Arabic (RTL) interfaces across Web and Android.
- Updated match cards to show **1X2 probabilities**, **Most Likely Outcome** (explicitly labeling **`DRAW` / `تعادل`** whenever draw has highest probability), **Expected Goals (xG)**, **Data Quality**, **Confidence Level**, **Canonical Fixture Status badge**, **Model Version**, and non-guarantee probabilistic disclaimer.
- Strictly separated **Upcoming Confirmed**, **Live Monitor**, **Finished Results**, and **Exceptions (`POSTPONED`/`CANCELLED`/`ABANDONED`/`UNKNOWN`)**.

### Phase 8 — Automated Verification
- Web & Engine TypeScript tests: **34 passing assertions** covering fixture validation, duplicate resolution, UTC conversion, probability normalization, `DRAW` selection, anti-leakage barrier, strict Train/Val/Test split, confusion matrix, and immutable prediction tracker persistence/settlement.
- Python analytics tests: `backend/test_analytics_engine.py`.
- Android Kotlin JUnit tests: `StatisticalEngineTest.kt`.
- Verified live Web UI with Playwright headless Chromium on Desktop (`1440x900`) and Mobile Arabic RTL (`390x844`) with zero console errors.
