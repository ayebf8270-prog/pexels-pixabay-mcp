# Football Intelligence

A bilingual (Arabic RTL / English LTR) football statistical analysis, probabilistic modeling, live match monitoring, chronological model evaluation, and Android APK platform.

## Architecture

1. **Web Command Center & Express Backend (`server.ts`, `src/`)**
   - Real-time data ingestion from ESPN Public Football Feeds (`eng.1`, `esp.1`, `ita.1`, `ger.1`, `fra.1`, `uefa.champions`) with strict provenance tracking, deduplication, and offline disk/browser caching.
   - Dixon-Coles bivariate Poisson + Dynamic Elo + Bayesian shrinkage statistical engine (`src/engine/statistics.ts`).
   - Strictly chronological walk-forward evaluator (`src/engine/backtest.ts`) tracking Log Loss, Brier Score, Accuracy, Calibration Reliability Bins, Precision/Recall, and safe Challenger model promotion without future data leakage.
   - Server-side Gemini Embedding 2 semantic search (`gemini-embedding-2`) and Google Search-grounded match intelligence research (`gemini-4-hydrogen`).
   - Firebase Firestore owner-isolated persistence (`firestore.rules`) + Google Sign-In.

2. **Native Android Application (`android-app/`)**
   - Written in Kotlin with Jetpack Compose + Material Design 3, Room Database (`FootballDatabase.kt`), WorkManager (`MatchSyncWorker.kt`), Retrofit (`EspnFootballApi.kt`), and `EncryptedSharedPreferences` (`SecurePreferencesManager.kt`).
   - Full Arabic RTL (`values-ar/strings.xml`) and English LTR (`values/strings.xml`) localization with runtime `AppCompatDelegate` locale switching.

3. **Python Analytics Service (`backend/`)**
   - FastAPI + NumPy + SciPy + Pandas + Scikit-learn module (`analytics_engine.py`, `main.py`).

## Installing the Android APK

1. Open the repository **Actions** tab (or **Releases** tab) on GitHub.
2. Download `app-debug.apk` from the latest `Build Football Intelligence Android APK & Run Tests` workflow artifact or Release.
3. Transfer to your Android phone (Android 8.0+ / API 26+) and install (enable *Install unknown apps* if prompted).

## Running Locally (Web Platform)

```bash
npm install
npm run dev
```

## Running Tests

```bash
npx tsx --test src/engine/statistics.test.ts
npx tsx --test firestore.rules.test.ts
```
