import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrackerSummaryReport,
  reconcileTrackerWithMatches,
  recordPreKickoffPredictions,
} from './predictionTracker.ts';
import type { FootballMatch, MatchPrediction } from '../engine/types.ts';

const T0 = Date.UTC(2026, 11, 6, 12, 0, 0);
const KICKOFF_FUTURE = T0 + 4 * 3600_000;
const KICKOFF_PAST = T0 - 4 * 3600_000;

function makeMatch(id: string, kickoffMs: number, overrides: Partial<FootballMatch> = {}): FootballMatch {
  return {
    id,
    externalId: id.split(':')[1] ?? id,
    leagueId: 'eng.1',
    season: '2026',
    kickoffIso: new Date(kickoffMs).toISOString(),
    status: 'scheduled',
    authoritativeStatus: 'SCHEDULED',
    homeTeamId: 'eng.1:359',
    homeTeamName: 'Arsenal',
    awayTeamId: 'eng.1:363',
    awayTeamName: 'Chelsea',
    homeScore: null,
    awayScore: null,
    provenance: {
      sourceId: 'espn',
      sourceName: 'ESPN',
      collectedAt: new Date(T0).toISOString(),
      updatedAt: new Date(T0).toISOString(),
      validationStatus: 'partial',
    },
    ...overrides,
  };
}

function makePred(match: FootballMatch, probs = { h: 0.52, d: 0.25, a: 0.23 }): MatchPrediction {
  return {
    matchId: match.id,
    leagueId: match.leagueId,
    homeTeamId: match.homeTeamId,
    homeTeamName: match.homeTeamName,
    awayTeamId: match.awayTeamId,
    awayTeamName: match.awayTeamName,
    kickoffIso: match.kickoffIso,
    predictedAt: new Date(T0).toISOString(),
    modelVersion: 'v1.3-dixon-coles-selective',
    fixtureStatus: 'SCHEDULED',
    homeWinProb: probs.h,
    drawProb: probs.d,
    awayWinProb: probs.a,
    mostLikelyOutcome:
      probs.d >= probs.h && probs.d >= probs.a ? 'DRAW' : probs.a > probs.h ? 'AWAY_WIN' : 'HOME_WIN',
    mostLikelyProb: Math.max(probs.h, probs.d, probs.a),
    expectedHomeGoals: 1.55,
    expectedAwayGoals: 0.95,
    topScorelines: [{ homeGoals: 1, awayGoals: 0, probability: 0.14 }],
    over15Prob: 0.72,
    over25Prob: 0.48,
    over35Prob: 0.25,
    bttsProb: 0.49,
    firstHalfHomeProb: 0.39,
    firstHalfDrawProb: 0.41,
    firstHalfAwayProb: 0.2,
    entropyUncertainty: 0.85,
    confidenceLevel: 'moderate',
    dataQuality: 'high',
    homeElo: 1580,
    awayElo: 1490,
    h2hSummary: {
      played: 2,
      homeWins: 1,
      draws: 1,
      awayWins: 0,
    },
    explanationEn: 'Test prediction',
    explanationAr: 'توقع تجريبي',
  };
}

test('persists pre-kickoff prediction, rejects post-kickoff saves, and preserves immutability against overwrites', () => {
  const upcomingMatch = makeMatch('eng.1:1001', KICKOFF_FUTURE);
  const alreadyFinished = makeMatch('eng.1:1002', KICKOFF_PAST, {
    status: 'completed',
    authoritativeStatus: 'FINISHED',
    homeScore: 2,
    awayScore: 1,
  });

  const map = new Map<string, FootballMatch>([
    [upcomingMatch.id, upcomingMatch],
    [alreadyFinished.id, alreadyFinished],
  ]);

  const initialPred = makePred(upcomingMatch, { h: 0.55, d: 0.25, a: 0.20 });
  const finishedPred = makePred(alreadyFinished, { h: 0.80, d: 0.10, a: 0.10 });

  const firstPass = recordPreKickoffPredictions([], [initialPred, finishedPred], map, T0);
  assert.equal(firstPass.addedCount, 1);
  assert.equal(firstPass.rejectedPostKickoff, 1);
  assert.equal(firstPass.records.length, 1);
  assert.ok(Date.parse(firstPass.records[0].predictionTimestamp) < KICKOFF_FUTURE);

  // Attempt overwrite with different probabilities later -> MUST NOT overwrite original snapshot
  const mutatedPred = makePred(upcomingMatch, { h: 0.20, d: 0.20, a: 0.60 });
  const secondPass = recordPreKickoffPredictions(firstPass.records, [mutatedPred], map, T0 + 1800_000);
  assert.equal(secondPass.addedCount, 0);
  assert.equal(secondPass.records[0].homeWinProb, 0.55);
  assert.equal(secondPass.records[0].mostLikelyOutcome, 'HOME_WIN');
});

test('reconciles finished and voided matches accurately without mutating original pre-kickoff probabilities', () => {
  const m1 = makeMatch('eng.1:2001', KICKOFF_FUTURE);
  const m2 = makeMatch('eng.1:2002', KICKOFF_FUTURE + 3600_000);
  const map = new Map<string, FootballMatch>([
    [m1.id, m1],
    [m2.id, m2],
  ]);

  const p1 = makePred(m1, { h: 0.60, d: 0.22, a: 0.18 });
  const p2 = makePred(m2, { h: 0.30, d: 0.42, a: 0.28 }); // DRAW is most likely

  const saved = recordPreKickoffPredictions([], [p1, p2], map, T0).records;
  assert.equal(saved.find((r) => r.fixtureId === m2.id)?.mostLikelyOutcome, 'DRAW');

  // Now m1 finishes 2-0 (Home Win) and m2 is CANCELLED
  const m1Finished = makeMatch('eng.1:2001', KICKOFF_FUTURE, {
    status: 'completed',
    authoritativeStatus: 'FINISHED',
    homeScore: 2,
    awayScore: 0,
  });
  const m2Cancelled = makeMatch('eng.1:2002', KICKOFF_FUTURE + 3600_000, {
    status: 'cancelled',
    authoritativeStatus: 'CANCELLED',
  });

  const recRes = reconcileTrackerWithMatches(saved, [m1Finished, m2Cancelled], KICKOFF_FUTURE + 7200_000);
  assert.equal(recRes.settledCount, 1);
  assert.equal(recRes.voidedCount, 1);

  const report = buildTrackerSummaryReport(recRes.records);
  assert.equal(report.totalTracked, 2);
  assert.equal(report.settledCount, 1);
  assert.equal(report.voidCount, 1);
  assert.equal(report.accuracy, 1);
  assert.ok(report.logLoss > 0 && report.logLoss < 0.6);
});
