# Football Intelligence — Statistical Analysis & Prediction Platform

Multilingual (**Arabic RTL** + **English LTR**) football analytics engine combining **Express + Vite React**, **Python FastAPI / scikit-learn**, and a **Native Android (Jetpack Compose / Kotlin / Room)** application backed by live ESPN & Football-Data.org feeds.

## Key Integrity & Modeling Architecture

- **Strict Canonical Fixture Validation (`SCHEDULED`, `TIMED`, `LIVE`, `FINISHED`, `POSTPONED`, `CANCELLED`, `ABANDONED`, `UNKNOWN`)**:
  - Excludes all finished, live, postponed, cancelled, abandoned, stale (>15m un-updated scheduled), or unverified fixtures from upcoming predictions.
  - Unified club identity mapping across ESPN and Football-Data.org without city/token collisions (`Stade Rennais FC 1901` ↔ `Rennes`, `1. FSV Mainz 05` ↔ `Mainz`, keeping `Real Madrid` vs `Atletico Madrid` strictly separate).
  - Canonical UTC storage & automatic stale cache refresh.
- **Calibrated Probabilistic Modeling & Strict Chronological Validation**:
  - Splits verified completed matches into strict chronological **Train (50%) → Validation (20%) → Holdout Test (30%)** with zero future leakage.
  - Evaluates `baseline-majority-class`, `baseline-historical-freq`, `v1.0-poisson-base`, `v1.1-elo-blended`, `v1.3-dixon-coles-selective`, and `v2.0-ml-logistic-calibrated` on unseen Holdout Test fixtures using **Accuracy**, **Macro F1**, **Multiclass Log Loss**, **Multiclass Brier Score**, **3×3 Confusion Matrix**, and **Calibration Error (ECE)**.
  - Exact largest-remainder basis-point 1X2 normalization (`P(H) + P(D) + P(A) = 1.0000`) and explicit `DRAW` selection whenever draw probability leads.
- **Immutable Pre-Kickoff Prediction Tracker**:
  - Persists prediction snapshots strictly prior to kickoff (`predictionTimestamp < kickoffTimestamp`) without overwrite, then reconciles against verified final results (`SETTLED` / `VOID`).

## Verification Commands

```bash
# 1. Run TypeScript unit & integration tests (34 tests)
npx --yes tsx --test src/lib/http.test.ts src/server/geminiService.test.ts src/server/footballDataOrg.test.ts src/server/predictionTracker.test.ts src/engine/fixtureValidation.test.ts src/engine/statistics.test.ts src/engine/backtest.test.ts firestore.rules.test.ts

# 2. Type-check and production build
npm run lint
npm run build

# 3. Run Python ML evaluation tests
PYTHONPATH=backend python3 -m unittest backend/test_analytics_engine.py

# 4. Run Android unit tests
cd android-app && gradle testDebugUnitTest --no-daemon
```

See [docs/TECHNICAL_AUDIT_REPORT.md](docs/TECHNICAL_AUDIT_REPORT.md) for the complete 8-phase audit and measured holdout results.

> Probabilistic statistical estimates only — not guaranteed outcomes.
