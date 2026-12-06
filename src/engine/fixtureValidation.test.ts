import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CACHE_STALE_TTL_MS,
  SCHEDULED_STALE_GRACE_MS,
  isCompletedVerifiedFixture,
  isConfirmedLiveFixture,
  isUpcomingConfirmedFixture,
  mapEspnCanonicalStatus,
  mapFootballDataCanonicalStatus,
  needsCacheRefresh,
  normalizeAndDeduplicateMatches,
  parseValidUtcIso,
  validateFixtureState,
} from './fixtureValidation.ts';
import type { FootballMatch } from './types.ts';

const NOW_MS = Date.UTC(2026, 11, 6, 15, 0, 0); // 2026-12-06T15:00:00Z

function baseMatch(overrides: Partial<FootballMatch> = {}): FootballMatch {
  return {
    id: 'eng.1:740999',
    externalId: '740999',
    leagueId: 'eng.1',
    season: '2026',
    kickoffIso: new Date(NOW_MS + 3 * 3600_000).toISOString(),
    status: 'scheduled',
    authoritativeStatus: 'SCHEDULED',
    homeTeamId: 'eng.1:359',
    homeTeamName: 'Arsenal',
    awayTeamId: 'eng.1:363',
    awayTeamName: 'Chelsea',
    homeScore: null,
    awayScore: null,
    provenance: {
      sourceId: 'espn-public-soccer',
      sourceName: 'ESPN Public Football Feed',
      collectedAt: new Date(NOW_MS - 120_000).toISOString(),
      updatedAt: new Date(NOW_MS - 120_000).toISOString(),
      validationStatus: 'partial',
    },
    ...overrides,
  };
}

test('excludes FINISHED fixtures from upcoming predictions (Bournemouth vs Hull City regression)', () => {
  const finished = baseMatch({
    id: 'eng.1:9001',
    homeTeamName: 'Bournemouth',
    awayTeamName: 'Hull City',
    kickoffIso: new Date(NOW_MS - 5 * 3600_000).toISOString(),
    status: 'completed',
    authoritativeStatus: 'FINISHED',
    homeScore: 0,
    awayScore: 2,
  });

  assert.equal(isUpcomingConfirmedFixture(finished, NOW_MS), false);
  assert.equal(isCompletedVerifiedFixture(finished), true);
  assert.equal(isConfirmedLiveFixture(finished, NOW_MS), false);
});

test('includes genuine future SCHEDULED and TIMED fixtures cleanly', () => {
  const scheduled = baseMatch({ status: 'scheduled', authoritativeStatus: 'SCHEDULED' });
  const timed = baseMatch({ id: 'eng.1:741000', status: 'timed', authoritativeStatus: 'TIMED' });

  assert.equal(isUpcomingConfirmedFixture(scheduled, NOW_MS), true);
  assert.equal(isUpcomingConfirmedFixture(timed, NOW_MS), true);
});

test('classifies LIVE fixtures strictly as live and excludes them from upcoming predictions (Everton vs Fulham regression)', () => {
  const live = baseMatch({
    homeTeamName: 'Everton',
    awayTeamName: 'Fulham',
    kickoffIso: new Date(NOW_MS - 45 * 60_000).toISOString(),
    status: 'live',
    authoritativeStatus: 'LIVE',
    homeScore: 1,
    awayScore: 1,
  });

  assert.equal(isConfirmedLiveFixture(live, NOW_MS), true);
  assert.equal(isUpcomingConfirmedFixture(live, NOW_MS), false);
});

test('classifies POSTPONED, CANCELLED, and ABANDONED fixtures correctly and excludes them from upcoming predictions', () => {
  const postponed = baseMatch({
    id: 'ita.1:1',
    leagueId: 'ita.1',
    status: 'postponed',
    authoritativeStatus: 'POSTPONED',
  });
  const cancelled = baseMatch({
    id: 'ita.1:2',
    leagueId: 'ita.1',
    status: 'cancelled',
    authoritativeStatus: 'CANCELLED',
  });
  const abandoned = baseMatch({
    id: 'ita.1:3',
    leagueId: 'ita.1',
    status: 'abandoned',
    authoritativeStatus: 'ABANDONED',
  });

  assert.equal(validateFixtureState(postponed, NOW_MS).canonicalStatus, 'POSTPONED');
  assert.equal(validateFixtureState(cancelled, NOW_MS).canonicalStatus, 'CANCELLED');
  assert.equal(validateFixtureState(abandoned, NOW_MS).canonicalStatus, 'ABANDONED');
  assert.equal(isUpcomingConfirmedFixture(postponed, NOW_MS), false);
  assert.equal(isUpcomingConfirmedFixture(cancelled, NOW_MS), false);
  assert.equal(isUpcomingConfirmedFixture(abandoned, NOW_MS), false);
});

test('maps ESPN and Football-Data statuses accurately and defaults unrecognized statuses to UNKNOWN', () => {
  assert.equal(mapEspnCanonicalStatus('STATUS_SCHEDULED', 'pre'), 'SCHEDULED');
  assert.equal(mapEspnCanonicalStatus('STATUS_TIMED', 'pre'), 'TIMED');
  assert.equal(mapEspnCanonicalStatus('STATUS_IN_PROGRESS', 'in'), 'LIVE');
  assert.equal(mapEspnCanonicalStatus('STATUS_FULL_TIME', 'post'), 'FINISHED');
  assert.equal(mapEspnCanonicalStatus('STATUS_POSTPONED', 'pre'), 'POSTPONED');
  assert.equal(mapEspnCanonicalStatus('STATUS_CANCELED', 'pre'), 'CANCELLED');
  assert.equal(mapEspnCanonicalStatus('STATUS_ABANDONED', 'post'), 'ABANDONED');
  assert.equal(mapEspnCanonicalStatus('WEIRD_UNHANDLED', ''), 'UNKNOWN');
  assert.equal(mapEspnCanonicalStatus('STATUS_SCHEDULED', 'pre', false), 'UNKNOWN');

  assert.equal(mapFootballDataCanonicalStatus('TIMED'), 'TIMED');
  assert.equal(mapFootballDataCanonicalStatus('PAUSED'), 'LIVE');
  assert.equal(mapFootballDataCanonicalStatus('FINISHED'), 'FINISHED');
  assert.equal(mapFootballDataCanonicalStatus('SUSPENDED'), 'ABANDONED');
  assert.equal(mapFootballDataCanonicalStatus('INVALID'), 'UNKNOWN');
});

test('converts offset timestamps accurately to canonical UTC ISO and rejects missing/invalid dates', () => {
  const offsetParsed = parseValidUtcIso('2026-12-06T18:30:00+02:00');
  assert.equal(offsetParsed.valid, true);
  assert.equal(offsetParsed.utcIso, '2026-12-06T16:30:00.000Z');

  assert.equal(parseValidUtcIso('').valid, false);
  assert.equal(parseValidUtcIso('not-a-date').valid, false);
  assert.equal(parseValidUtcIso('2015-01-01T00:00:00Z').valid, false);
  assert.equal(parseValidUtcIso(null).valid, false);
});

test('flags elapsed SCHEDULED fixtures beyond grace period as stale UNKNOWN and triggers cache refresh', () => {
  const staleScheduled = baseMatch({
    kickoffIso: new Date(NOW_MS - (SCHEDULED_STALE_GRACE_MS + 60_000)).toISOString(),
    status: 'scheduled',
    authoritativeStatus: 'SCHEDULED',
  });
  const check = validateFixtureState(staleScheduled, NOW_MS);
  assert.equal(check.canonicalStatus, 'UNKNOWN');
  assert.equal(check.stale, true);
  assert.equal(isUpcomingConfirmedFixture(staleScheduled, NOW_MS), false);

  const freshCacheIso = new Date(NOW_MS - 60_000).toISOString();
  const refreshCheck = needsCacheRefresh(freshCacheIso, [staleScheduled], NOW_MS, CACHE_STALE_TTL_MS);
  assert.equal(refreshCheck.stale, true);
});

test('deduplicates cross-provider fixtures and unifies team IDs without dropping valid matches', () => {
  const espnFixture = baseMatch({
    id: 'fra.1:77001',
    externalId: '77001',
    leagueId: 'fra.1',
    homeTeamId: 'fra.1:169',
    homeTeamName: 'Rennes',
    awayTeamId: 'fra.1:174',
    awayTeamName: 'Lens',
    kickoffIso: '2026-12-08T19:00:00Z',
  });
  const fdDuplicate = baseMatch({
    id: 'fra.1:fd-998877',
    externalId: 'fd-998877',
    leagueId: 'fra.1',
    homeTeamId: 'fra.1:fd-529',
    homeTeamName: 'Stade Rennais FC 1901',
    awayTeamId: 'fra.1:fd-546',
    awayTeamName: 'Racing Club de Lens',
    kickoffIso: '2026-12-08T20:00:00Z',
    provenance: {
      sourceId: 'football-data-v4',
      sourceName: 'Football-Data.org v4',
      collectedAt: new Date(NOW_MS).toISOString(),
      updatedAt: new Date(NOW_MS).toISOString(),
      validationStatus: 'partial',
    },
  });
  const invalidIds = baseMatch({
    id: 'bad-team-match',
    homeTeamId: 'eng.1:359',
    awayTeamId: 'eng.1:359',
  });

  const res = normalizeAndDeduplicateMatches([espnFixture, fdDuplicate, invalidIds], NOW_MS);
  assert.equal(res.invalidDropped, 1);
  assert.equal(res.duplicatesRemoved, 1);
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].homeTeamId, 'fra.1:169');
  assert.equal(res.matches[0].awayTeamId, 'fra.1:174');
});
