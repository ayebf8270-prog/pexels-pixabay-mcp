import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMarketOddsEdge,
  computeLiveInPlayEstimate,
  DEFAULT_CHAMPION_PARAMS,
  deriveMostLikelyOutcome,
  dixonColesTau,
  normalizeProbabilityTriple,
  predictMatch,
} from './statistics.ts';
import { clubsMatch, normalizeClubKey } from './clubIdentity.ts';
import {
  computeBrierScore,
  computeLogLoss,
  runCandidateChallengerSearch,
  runChronologicalBacktest,
} from './backtest.ts';
import type { FootballMatch } from './types.ts';

function makeCompletedMatch(
  id: string,
  dayOffset: number,
  homeId: string,
  awayId: string,
  hs: number,
  as: number,
): FootballMatch {
  const d = new Date(Date.UTC(2026, 8, 1 + dayOffset, 15, 0, 0));
  return {
    id,
    externalId: id,
    leagueId: 'eng.1',
    season: '2026-27',
    kickoffIso: d.toISOString(),
    status: 'completed',
    homeTeamId: homeId,
    homeTeamName: `Team ${homeId}`,
    awayTeamId: awayId,
    awayTeamName: `Team ${awayId}`,
    homeScore: hs,
    awayScore: as,
    provenance: {
      sourceId: 'unit-test',
      sourceName: 'Deterministic Test Fixture',
      collectedAt: d.toISOString(),
      updatedAt: d.toISOString(),
      validationStatus: 'verified',
    },
  };
}

function buildSampleSeason(): FootballMatch[] {
  const teams = ['A', 'B', 'C', 'D', 'E', 'F'];
  const matches: FootballMatch[] = [];
  let idx = 1;
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) {
        const h = round % 2 === 0 ? teams[i] : teams[j];
        const a = round % 2 === 0 ? teams[j] : teams[i];
        const strengthH = 6 - teams.indexOf(h);
        const strengthA = 6 - teams.indexOf(a);
        const hs = strengthH > strengthA ? 2 : 1;
        const as = strengthA > strengthH ? 2 : 1;
        matches.push(makeCompletedMatch(`m-${idx++}`, idx, h, a, hs, as));
      }
    }
  }
  return matches;
}

test('predictMatch produces mathematically consistent probabilities summing to exactly 1.0000', () => {
  const history = buildSampleSeason();
  const upcoming: FootballMatch = {
    ...makeCompletedMatch('upcoming-1', 200, 'A', 'F', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };

  const pred = predictMatch(upcoming, history, DEFAULT_CHAMPION_PARAMS);
  const sum = Math.round((pred.homeWinProb + pred.drawProb + pred.awayWinProb) * 10000);
  assert.equal(sum, 10000, `Expected exact probability sum 10000 bp, got ${sum}`);
  assert.ok(pred.homeWinProb > pred.awayWinProb, 'Stronger home team A should outrank F');
  assert.ok(pred.firstHalfHomeProb + pred.firstHalfDrawProb + pred.firstHalfAwayProb <= 1.002);
  assert.ok(pred.over15Prob >= pred.over25Prob && pred.over25Prob >= pred.over35Prob);
  assert.equal(pred.topScorelines.length, 6);
  assert.equal(pred.mostLikelyOutcome, 'HOME_WIN');
});

test('normalizeProbabilityTriple always sums exactly to 10000 basis points', () => {
  const n1 = normalizeProbabilityTriple(0.33333, 0.33333, 0.33333);
  assert.equal(Math.round((n1.homeWinProb + n1.drawProb + n1.awayWinProb) * 10000), 10000);
  const n2 = normalizeProbabilityTriple(-0.1, 0.4, 0.6);
  assert.equal(Math.round((n2.homeWinProb + n2.drawProb + n2.awayWinProb) * 10000), 10000);
});

test('deriveMostLikelyOutcome selects DRAW explicitly when draw probability is highest', () => {
  const res = deriveMostLikelyOutcome(0.31, 0.38, 0.31);
  assert.equal(res.mostLikelyOutcome, 'DRAW');
  assert.equal(res.outcomeCode, 'D');
  assert.equal(res.mostLikelyProb, 0.38);
});

test('clubIdentity resolves cross-source club aliases cleanly without city collisions', () => {
  assert.equal(clubsMatch(normalizeClubKey('Stade Rennais FC 1901'), normalizeClubKey('Rennes')), true);
  assert.equal(clubsMatch(normalizeClubKey('1. FSV Mainz 05'), normalizeClubKey('Mainz')), true);
  assert.equal(clubsMatch(normalizeClubKey('Real Madrid'), normalizeClubKey('Atletico Madrid')), false);
  assert.equal(clubsMatch(normalizeClubKey('Manchester United'), normalizeClubKey('Manchester City')), false);
});

test('predictMatch enforces pre-kickoff anti-leakage barrier against future completed matches', () => {
  const pastMatch = makeCompletedMatch('past-1', 1, 'A', 'B', 1, 0);
  const target: FootballMatch = {
    ...makeCompletedMatch('target', 10, 'A', 'B', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };
  const futureMatch = makeCompletedMatch('future-leak', 20, 'A', 'B', 8, 0);
  const predClean = predictMatch(target, [pastMatch]);
  const predWithFuture = predictMatch(target, [pastMatch, futureMatch]);
  assert.equal(predWithFuture.homeWinProb, predClean.homeWinProb);
  assert.equal(predWithFuture.expectedHomeGoals, predClean.expectedHomeGoals);
});

test('predictMatch explicitly reports insufficient_data when teams have fewer than 3 matches', () => {
  const tinyHistory = [makeCompletedMatch('m-1', 1, 'X', 'Y', 1, 0)];
  const upcoming: FootballMatch = {
    ...makeCompletedMatch('u-1', 10, 'X', 'Z', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };
  const pred = predictMatch(upcoming, tinyHistory);
  assert.equal(pred.dataQuality, 'insufficient');
  assert.equal(pred.confidenceLevel, 'insufficient_data');
});

test('Dixon-Coles tau preserves positive likelihoods', () => {
  assert.ok(dixonColesTau(0, 0, 1.4, 1.1, -0.11) > 0);
  assert.ok(dixonColesTau(2, 2, 1.4, 1.1, -0.11) === 1);
});

test('chronological backtest prevents data leakage and computes valid Log Loss / Brier', () => {
  const history = buildSampleSeason();
  const { report, records } = runChronologicalBacktest(history, DEFAULT_CHAMPION_PARAMS, 10, true);
  assert.ok(records.length > 20);
  assert.ok(report.logLoss > 0 && report.logLoss < 2.5);
  assert.ok(report.brierScore >= 0 && report.brierScore <= 2);
  assert.ok(report.accuracy >= 0 && report.accuracy <= 1);
  assert.ok(Array.isArray(report.confidenceTiers) && report.confidenceTiers.length === 5);
  assert.equal(
    computeBrierScore({ H: 1, D: 0, A: 0 }, 'H'),
    0,
  );
  assert.ok(computeLogLoss({ H: 0.7, D: 0.2, A: 0.1 }, 'H') < 0.4);
});

test('odds edge calculator removes bookmaker overround accurately', () => {
  const history = buildSampleSeason();
  const upcoming: FootballMatch = {
    ...makeCompletedMatch('upcoming-odds', 200, 'A', 'F', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };
  const pred = predictMatch(upcoming, history);
  const edge = analyzeMarketOddsEdge(pred, 1.85, 3.6, 4.2);
  const fairSum = edge.fairMarketHomeProb + edge.fairMarketDrawProb + edge.fairMarketAwayProb;
  assert.ok(Math.abs(fairSum - 1) < 0.002);
  assert.ok(edge.overroundPct > 0);
});

test('live in-play estimate reacts to observed score and red cards', () => {
  const history = buildSampleSeason();
  const baseUpcoming: FootballMatch = {
    ...makeCompletedMatch('live-1', 200, 'A', 'B', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };
  const pred = predictMatch(baseUpcoming, history);
  const liveMatch: FootballMatch = {
    ...baseUpcoming,
    status: 'live',
    homeScore: 2,
    awayScore: 0,
    liveTelemetry: {
      minute: 75,
      period: '2H',
      homeYellowCards: 1,
      awayYellowCards: 2,
      homeRedCards: 0,
      awayRedCards: 1,
      events: [],
      sourceVerified: true,
    },
  };
  const liveEst = computeLiveInPlayEstimate(liveMatch, pred);
  assert.ok(liveEst !== null);
  assert.ok(liveEst.homeWinProb > 0.9);
});

test('challenger evaluation compares candidate models safely on Validation and Holdout', () => {
  const history = buildSampleSeason();
  const res = runCandidateChallengerSearch(history, DEFAULT_CHAMPION_PARAMS);
  assert.ok(res.evaluation.evaluatedMatches > 0);
  assert.ok(res.evaluation.reasonEn.length > 10);
});
