import test from 'node:test';
import assert from 'node:assert/strict';
import type { FootballMatch } from '../engine/types';
import {
  mergeFootballDataIntoMatchMap,
  normalizeClubKey,
  parseFootballDataMatch,
} from './footballDataOrg';

test('normalizeClubKey aligns club names across ESPN and Football-Data.org', () => {
  assert.equal(normalizeClubKey('Arsenal FC'), normalizeClubKey('Arsenal'));
  assert.equal(normalizeClubKey('Manchester United FC'), normalizeClubKey('Man Utd'));
  assert.equal(normalizeClubKey('FC Internazionale Milano'), normalizeClubKey('Inter'));
  assert.equal(normalizeClubKey('Paris Saint-Germain FC'), normalizeClubKey('PSG'));
});

test('parseFootballDataMatch captures official half-time and full-time scores', () => {
  const parsed = parseFootballDataMatch(
    {
      id: 560913,
      utcDate: '2026-12-05T15:00:00Z',
      status: 'FINISHED',
      season: { startDate: '2026-08-21' },
      homeTeam: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal' },
      awayTeam: { id: 61, name: 'Chelsea FC', shortName: 'Chelsea' },
      score: {
        fullTime: { home: 2, away: 1 },
        halfTime: { home: 1, away: 0 },
      },
    },
    'eng.1',
    '2026-12-05T18:00:00Z',
  );

  assert.ok(parsed);
  assert.equal(parsed.status, 'completed');
  assert.equal(parsed.homeScore, 2);
  assert.equal(parsed.awayScore, 1);
  assert.equal(parsed.homeHalfScore, 1);
  assert.equal(parsed.awayHalfScore, 0);
  assert.equal(parsed.provenance.sourceId, 'football-data-v4');
});

test('mergeFootballDataIntoMatchMap deduplicates fixtures and detects dual verification vs conflicts', () => {
  const nowIso = '2026-12-05T20:00:00Z';
  const existingMatch: FootballMatch = {
    id: 'eng.1:740001',
    externalId: '740001',
    leagueId: 'eng.1',
    season: '2026',
    kickoffIso: '2026-12-05T15:00:00Z',
    status: 'completed',
    homeTeamId: 'eng.1:359',
    homeTeamName: 'Arsenal',
    awayTeamId: 'eng.1:363',
    awayTeamName: 'Chelsea',
    homeScore: 2,
    awayScore: 1,
    provenance: {
      sourceId: 'espn-public-soccer',
      sourceName: 'ESPN Public Football Feed',
      collectedAt: nowIso,
      updatedAt: nowIso,
      validationStatus: 'verified',
    },
  };

  const matchMap = new Map<string, FootballMatch>([[existingMatch.id, existingMatch]]);
  const fdAgree = parseFootballDataMatch(
    {
      id: 901,
      utcDate: '2026-12-05T15:00:00Z',
      status: 'FINISHED',
      homeTeam: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal' },
      awayTeam: { id: 61, name: 'Chelsea FC', shortName: 'Chelsea' },
      score: { fullTime: { home: 2, away: 1 }, halfTime: { home: 1, away: 0 } },
    },
    'eng.1',
    nowIso,
  )!;

  const res1 = mergeFootballDataIntoMatchMap(matchMap, [fdAgree], nowIso);
  assert.equal(matchMap.size, 1);
  assert.equal(res1.mergedExisting, 1);
  assert.equal(res1.conflicts, 0);
  const updated = matchMap.get('eng.1:740001')!;
  assert.equal(updated.homeHalfScore, 1);
  assert.equal(updated.awayHalfScore, 0);
  assert.equal(updated.provenance.sourceId, 'dual-espn-footballdata');

  // Verify conflicting score triggers partial validation rather than overwriting verified score
  const fdConflict = parseFootballDataMatch(
    {
      id: 901,
      utcDate: '2026-12-05T15:00:00Z',
      status: 'FINISHED',
      homeTeam: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal' },
      awayTeam: { id: 61, name: 'Chelsea FC', shortName: 'Chelsea' },
      score: { fullTime: { home: 3, away: 1 }, halfTime: { home: 1, away: 0 } },
    },
    'eng.1',
    nowIso,
  )!;
  const res2 = mergeFootballDataIntoMatchMap(matchMap, [fdConflict], nowIso);
  assert.equal(res2.conflicts, 1);
  const conflicted = matchMap.get('eng.1:740001')!;
  assert.equal(conflicted.homeScore, 2);
  assert.equal(conflicted.provenance.validationStatus, 'partial');

  // Verify Frankfurt vs Bremen and Man United variants deduplicate cleanly
  const deMatch: FootballMatch = {
    id: 'ger.1:740999',
    externalId: '740999',
    leagueId: 'ger.1',
    season: '2026',
    kickoffIso: '2026-12-05T17:30:00Z',
    status: 'completed',
    homeTeamId: 'ger.1:125',
    homeTeamName: 'Eintracht Frankfurt',
    awayTeamId: 'ger.1:137',
    awayTeamName: 'Werder Bremen',
    homeScore: 2,
    awayScore: 1,
    provenance: {
      sourceId: 'espn-public-soccer',
      sourceName: 'ESPN Public Football Feed',
      collectedAt: nowIso,
      updatedAt: nowIso,
      validationStatus: 'verified',
    },
  };
  const deMap = new Map<string, FootballMatch>([[deMatch.id, deMatch]]);
  const fdDe = parseFootballDataMatch(
    {
      id: 888,
      utcDate: '2026-12-05T17:30:00Z',
      status: 'FINISHED',
      homeTeam: { id: 19, name: 'Eintracht Frankfurt', shortName: 'Frankfurt' },
      awayTeam: { id: 12, name: 'SV Werder Bremen', shortName: 'Bremen' },
      score: { fullTime: { home: 2, away: 1 }, halfTime: { home: 1, away: 1 } },
    },
    'ger.1',
    nowIso,
  )!;
  const deRes = mergeFootballDataIntoMatchMap(deMap, [fdDe], nowIso);
  assert.equal(deMap.size, 1);
  assert.equal(deRes.mergedExisting, 1);
  assert.equal(deMap.get('ger.1:740999')!.homeHalfScore, 1);
});
