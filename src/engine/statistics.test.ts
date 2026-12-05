import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMarketOddsEdge,
  computeLiveInPlayEstimate,
  DEFAULT_CHAMPION_PARAMS,
  dixonColesTau,
  predictMatch,
} from './statistics.ts';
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

test('predictMatch produces mathematically consistent probabilities summing to 1', () => {
  const history = buildSampleSeason();
  const upcoming: FootballMatch = {
    ...makeCompletedMatch('upcoming-1', 200, 'A', 'F', 0, 0),
    status: 'scheduled',
    homeScore: null,
    awayScore: null,
  };

  const pred = predictMatch(upcoming, history, DEFAULT_CHAMPION_PARAMS);
  const sum = pred.homeWinProb + pred.drawProb + pred.awayWinProb;
  assert.ok(Math.abs(sum - 1) < 0.002, `Expected probability sum ~1, got ${sum}`);
  assert.ok(pred.homeWinProb > pred.awayWinProb, 'Stronger home team A should outrank F');
  assert.ok(pred.firstHalfHomeProb + pred.firstHalfDrawProb + pred.firstHalfAwayProb <= 1.002);
  assert.ok(pred.over15Prob >= pred.over25Prob && pred.over25Prob >= pred.over35Prob);
  assert.equal(pred.topScorelines.length, 6);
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

test('challenger evaluation compares candidate models safely', () => {
  const history = buildSampleSeason();
  const res = runCandidateChallengerSearch(history, DEFAULT_CHAMPION_PARAMS);
  assert.ok(res.evaluation.evaluatedMatches > 0);
  assert.ok(res.evaluation.reasonEn.length > 10);
});
