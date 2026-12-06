import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeConfusionMatrix3x3,
  evaluateModelSuite,
  splitChronologically,
} from './backtest.ts';
import { DEFAULT_CHAMPION_PARAMS } from './statistics.ts';
import type { FootballMatch } from './types.ts';

function buildMultiClubDataset(count = 120): FootballMatch[] {
  const clubs = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const list: FootballMatch[] = [];
  for (let i = 0; i < count; i++) {
    const h = clubs[i % clubs.length];
    const a = clubs[(i + 1 + Math.floor(i / clubs.length)) % clubs.length];
    const hIdx = clubs.indexOf(h);
    const aIdx = clubs.indexOf(a);
    const hs = hIdx < aIdx ? 2 : hIdx === aIdx + 1 ? 1 : 1;
    const as = aIdx < hIdx ? 2 : hIdx === aIdx + 1 ? 1 : 0;
    const d = new Date(Date.UTC(2026, 7, 1) + i * 24 * 3600_000);
    list.push({
      id: `eng.1:bt-${i}`,
      externalId: `bt-${i}`,
      leagueId: i % 2 === 0 ? 'eng.1' : 'esp.1',
      season: '2026',
      kickoffIso: d.toISOString(),
      status: 'completed',
      authoritativeStatus: 'FINISHED',
      homeTeamId: `t-${h}`,
      homeTeamName: `Club ${h}`,
      awayTeamId: `t-${a}`,
      awayTeamName: `Club ${a}`,
      homeScore: hs,
      awayScore: as,
      provenance: {
        sourceId: 'test',
        sourceName: 'Test',
        collectedAt: d.toISOString(),
        updatedAt: d.toISOString(),
        validationStatus: 'verified',
      },
    });
  }
  return list;
}

test('splitChronologically enforces strict Train < Validation < Holdout Test ordering with zero leakage', () => {
  // Intentionally shuffle input dates to ensure splitter enforces chronological ordering
  const dataset = buildMultiClubDataset(100).reverse();
  const splits = splitChronologically(dataset);

  assert.equal(splits.train.length, 50);
  assert.equal(splits.validation.length, 20);
  assert.equal(splits.test.length, 30);

  const maxTrainMs = Date.parse(splits.train[splits.train.length - 1].kickoffIso);
  const minValMs = Date.parse(splits.validation[0].kickoffIso);
  const maxValMs = Date.parse(splits.validation[splits.validation.length - 1].kickoffIso);
  const minTestMs = Date.parse(splits.test[0].kickoffIso);

  assert.ok(maxTrainMs < minValMs, 'Training matches must strictly precede validation');
  assert.ok(maxValMs < minTestMs, 'Validation matches must strictly precede holdout test');
});

test('evaluateModelSuite compares baselines and trained ML model strictly on unseen Holdout Test matches', () => {
  const dataset = buildMultiClubDataset(140);
  const suite = evaluateModelSuite(dataset, DEFAULT_CHAMPION_PARAMS);

  const versions = suite.reports.map((r) => r.modelVersion);
  assert.ok(versions.includes('baseline-majority-class'));
  assert.ok(versions.includes('baseline-historical-freq'));
  assert.ok(versions.includes('v1.0-poisson-base'));
  assert.ok(versions.includes('v1.3-dixon-coles-selective'));
  assert.ok(versions.includes('v2.0-ml-logistic-calibrated'));

  assert.equal(suite.splitMetadata.testCount, 42);
  for (const rep of suite.reports) {
    assert.equal(rep.matchesEvaluated, 42);
    assert.equal(rep.splitLabel, 'holdout_test');
    assert.ok(rep.macroF1 >= 0 && rep.macroF1 <= 1);
    const cmTotal = rep.confusionMatrix.counts.flat().reduce((a, b) => a + b, 0);
    assert.equal(cmTotal, 42);
  }
});

test('computeConfusionMatrix3x3 aggregates actual rows vs predicted columns cleanly', () => {
  const cm = computeConfusionMatrix3x3([
    { actualOutcome: 'H', predictedOutcome: 'H' },
    { actualOutcome: 'D', predictedOutcome: 'D' },
    { actualOutcome: 'A', predictedOutcome: 'H' },
  ]);
  assert.deepEqual(cm.counts, [
    [1, 0, 0],
    [0, 1, 0],
    [1, 0, 0],
  ]);
});
