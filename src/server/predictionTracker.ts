import fs from 'node:fs';
import path from 'node:path';
import {
  computeBrierScore,
  computeConfusionMatrix3x3,
  computeLogLoss,
  getActualOutcome,
} from '../engine/backtest.ts';
import {
  fromLegacyMatchStatus,
  isUpcomingConfirmedFixture,
} from '../engine/fixtureValidation.ts';
import { deriveMostLikelyOutcome } from '../engine/statistics.ts';
import type {
  FootballMatch,
  MatchPrediction,
  OutcomeCode,
  TrackedPredictionRecord,
  TrackerSummaryReport,
} from '../engine/types.ts';

const DEFAULT_TRACKER_FILE = path.resolve(process.cwd(), 'data', 'prediction_tracker.json');

function roundTo(v: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round(v * f) / f;
}

export function outcomeFromMostLikely(
  mostLikely: TrackedPredictionRecord['mostLikelyOutcome'],
): OutcomeCode {
  if (mostLikely === 'HOME_WIN') return 'H';
  if (mostLikely === 'DRAW') return 'D';
  return 'A';
}

export function loadTrackerRecords(filePath: string = DEFAULT_TRACKER_FILE): TrackedPredictionRecord[] {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (Array.isArray(parsed)) {
        return parsed as TrackedPredictionRecord[];
      }
    }
  } catch (err) {
    console.error('Failed to read prediction tracker:', err);
  }
  return [];
}

export function saveTrackerRecords(
  records: TrackedPredictionRecord[],
  filePath: string = DEFAULT_TRACKER_FILE,
): void {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, JSON.stringify(records, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to persist prediction tracker:', err);
  }
}

/**
 * Persists strictly pre-kickoff immutable predictions.
 * - Rejects fixtures that have already started, finished, postponed, cancelled, or unknown.
 * - Strictly requires predictionTimestamp < kickoffTimestamp.
 * - Never overwrites an existing saved pre-kickoff snapshot for the same fixtureId.
 */
export function recordPreKickoffPredictions(
  existingRecords: TrackedPredictionRecord[],
  predictions: MatchPrediction[],
  matchesById: Map<string, FootballMatch>,
  nowMs: number = Date.now(),
): {
  records: TrackedPredictionRecord[];
  addedCount: number;
  rejectedPostKickoff: number;
} {
  const byFixtureId = new Map<string, TrackedPredictionRecord>();
  for (const r of existingRecords) {
    byFixtureId.set(r.fixtureId, r);
  }

  let addedCount = 0;
  let rejectedPostKickoff = 0;
  const nowIso = new Date(nowMs).toISOString();

  for (const pred of predictions) {
    if (byFixtureId.has(pred.matchId)) {
      // Immutability guarantee: NEVER overwrite original pre-kickoff prediction
      continue;
    }

    const match = matchesById.get(pred.matchId);
    if (!match || !isUpcomingConfirmedFixture(match, nowMs)) {
      rejectedPostKickoff++;
      continue;
    }

    const kickoffMs = Date.parse(match.kickoffIso);
    if (!Number.isFinite(kickoffMs) || nowMs >= kickoffMs) {
      rejectedPostKickoff++;
      continue;
    }

    const derived = deriveMostLikelyOutcome(
      pred.homeWinProb,
      pred.drawProb,
      pred.awayWinProb,
    );

    const record: TrackedPredictionRecord = {
      fixtureId: match.id,
      leagueId: match.leagueId,
      homeTeamId: match.homeTeamId,
      homeTeam: match.homeTeamName,
      awayTeamId: match.awayTeamId,
      awayTeam: match.awayTeamName,
      kickoffTimestamp: match.kickoffIso,
      predictionTimestamp: nowIso,
      homeWinProb: pred.homeWinProb,
      drawProb: pred.drawProb,
      awayWinProb: pred.awayWinProb,
      mostLikelyOutcome: derived.mostLikelyOutcome,
      expectedHomeGoals: pred.expectedHomeGoals,
      expectedAwayGoals: pred.expectedAwayGoals,
      bttsProb: pred.bttsProb,
      over25Prob: pred.over25Prob,
      dataQuality: pred.dataQuality,
      confidenceLevel: pred.confidenceLevel,
      modelVersion: pred.modelVersion,
      status: 'PENDING',
      actualHomeScore: null,
      actualAwayScore: null,
      actualOutcome: null,
      isCorrect: null,
      logLoss: null,
      brierScore: null,
      settledAt: null,
    };

    byFixtureId.set(match.id, record);
    addedCount++;
  }

  const next = Array.from(byFixtureId.values()).sort(
    (a, b) => Date.parse(b.kickoffTimestamp) - Date.parse(a.kickoffTimestamp),
  );
  return { records: next, addedCount, rejectedPostKickoff };
}

/**
 * Reconciles pending immutable pre-kickoff predictions against verified final match results.
 * Never mutates the original predictionTimestamp or probabilities.
 */
export function reconcileTrackerWithMatches(
  existingRecords: TrackedPredictionRecord[],
  matches: FootballMatch[],
  nowMs: number = Date.now(),
): {
  records: TrackedPredictionRecord[];
  settledCount: number;
  voidedCount: number;
} {
  const byId = new Map<string, FootballMatch>();
  for (const m of matches) {
    byId.set(m.id, m);
  }

  const nowIso = new Date(nowMs).toISOString();
  let settledCount = 0;
  let voidedCount = 0;

  const updated = existingRecords.map((rec) => {
    if (rec.status !== 'PENDING') return rec;

    const match = byId.get(rec.fixtureId);
    if (!match) return rec;

    const canonical = fromLegacyMatchStatus(match.status, match.authoritativeStatus);
    if (canonical === 'FINISHED' && typeof match.homeScore === 'number' && typeof match.awayScore === 'number') {
      const actualOutcome = getActualOutcome(match.homeScore, match.awayScore);
      const predCode = outcomeFromMostLikely(rec.mostLikelyOutcome);
      const probs = { H: rec.homeWinProb, D: rec.drawProb, A: rec.awayWinProb };
      settledCount++;
      return {
        ...rec,
        status: 'SETTLED' as const,
        actualHomeScore: match.homeScore,
        actualAwayScore: match.awayScore,
        actualOutcome,
        isCorrect: predCode === actualOutcome,
        logLoss: roundTo(computeLogLoss(probs, actualOutcome), 4),
        brierScore: roundTo(computeBrierScore(probs, actualOutcome), 4),
        settledAt: nowIso,
      };
    }

    if (canonical === 'CANCELLED' || canonical === 'POSTPONED' || canonical === 'ABANDONED') {
      voidedCount++;
      return {
        ...rec,
        status: 'VOID' as const,
        settledAt: nowIso,
      };
    }

    return rec;
  });

  return { records: updated, settledCount, voidedCount };
}

export function buildTrackerSummaryReport(
  records: TrackedPredictionRecord[],
): TrackerSummaryReport {
  const settled = records.filter(
    (r) =>
      r.status === 'SETTLED' &&
      r.actualOutcome !== null &&
      typeof r.logLoss === 'number' &&
      typeof r.brierScore === 'number',
  );
  const pendingCount = records.filter((r) => r.status === 'PENDING').length;
  const voidCount = records.filter((r) => r.status === 'VOID').length;

  const n = settled.length;
  const accuracy =
    n > 0 ? roundTo(settled.filter((r) => r.isCorrect === true).length / n, 4) : 0;
  const logLoss =
    n > 0 ? roundTo(settled.reduce((acc, r) => acc + (r.logLoss ?? 0), 0) / n, 4) : 0;
  const brierScore =
    n > 0 ? roundTo(settled.reduce((acc, r) => acc + (r.brierScore ?? 0), 0) / n, 4) : 0;

  const cmPairs = settled.map((r) => ({
    actualOutcome: r.actualOutcome!,
    predictedOutcome: outcomeFromMostLikely(r.mostLikelyOutcome),
  }));
  const confusionMatrix = computeConfusionMatrix3x3(cmPairs);

  const codes: OutcomeCode[] = ['H', 'D', 'A'];
  const f1s = codes.map((c) => {
    const tp = cmPairs.filter((x) => x.predictedOutcome === c && x.actualOutcome === c).length;
    const fp = cmPairs.filter((x) => x.predictedOutcome === c && x.actualOutcome !== c).length;
    const fn = cmPairs.filter((x) => x.predictedOutcome !== c && x.actualOutcome === c).length;
    const prec = tp + fp > 0 ? tp / (tp + fp) : 0;
    const rec = tp + fn > 0 ? tp / (tp + fn) : 0;
    return prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
  });
  const macroF1 = roundTo((f1s[0] + f1s[1] + f1s[2]) / 3, 3);

  return {
    totalTracked: records.length,
    pendingCount,
    settledCount: n,
    voidCount,
    accuracy,
    logLoss,
    brierScore,
    macroF1,
    confusionMatrix,
    records,
  };
}
