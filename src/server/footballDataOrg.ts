import { clubsMatch, normalizeClubKey } from '../engine/clubIdentity.ts';
import {
  mapFootballDataCanonicalStatus,
  parseValidUtcIso,
  toLegacyMatchStatus,
} from '../engine/fixtureValidation.ts';
import type { CanonicalFixtureStatus, FootballMatch, MatchStatus } from '../engine/types.ts';

export { clubsMatch, normalizeClubKey };

export const FOOTBALL_DATA_COMPETITION_CODES: Record<string, string> = {
  'eng.1': 'PL',
  'esp.1': 'PD',
  'ita.1': 'SA',
  'ger.1': 'BL1',
  'fra.1': 'FL1',
  'uefa.champions': 'CL',
};

export function mapFootballDataStatus(fdStatus?: string): MatchStatus {
  return toLegacyMatchStatus(mapFootballDataCanonicalStatus(fdStatus, true));
}

export function parseFootballDataMatch(
  raw: any,
  leagueId: string,
  nowIso: string,
): FootballMatch | null {
  if (!raw?.id || !raw?.homeTeam?.name || !raw?.awayTeam?.name) return null;

  const ts = parseValidUtcIso(raw.utcDate);
  const rawProviderStatus = typeof raw.status === 'string' ? raw.status : undefined;
  const canonicalStatus: CanonicalFixtureStatus = mapFootballDataCanonicalStatus(
    rawProviderStatus,
    ts.valid,
  );
  const status = toLegacyMatchStatus(canonicalStatus);

  const fullHome = raw.score?.fullTime?.home;
  const fullAway = raw.score?.fullTime?.away;
  const halfHome = raw.score?.halfTime?.home;
  const halfAway = raw.score?.halfTime?.away;

  const canCarryScore = canonicalStatus === 'FINISHED' || canonicalStatus === 'LIVE';
  const homeScore =
    canCarryScore && typeof fullHome === 'number' && Number.isFinite(fullHome) ? fullHome : null;
  const awayScore =
    canCarryScore && typeof fullAway === 'number' && Number.isFinite(fullAway) ? fullAway : null;

  const homeHalfScore =
    canCarryScore && typeof halfHome === 'number' && Number.isFinite(halfHome) ? halfHome : null;
  const awayHalfScore =
    canCarryScore && typeof halfAway === 'number' && Number.isFinite(halfAway) ? halfAway : null;

  const kickoffIso = ts.valid ? ts.utcIso : 'INVALID_DATE';
  const seasonYear = raw.season?.startDate
    ? String(raw.season.startDate).slice(0, 4)
    : ts.valid
      ? String(new Date(ts.epochMs).getUTCFullYear())
      : String(new Date().getUTCFullYear());

  const validationStatus =
    canonicalStatus === 'UNKNOWN' ||
    (canonicalStatus === 'FINISHED' && (homeScore === null || awayScore === null))
      ? 'partial'
      : 'verified';

  const cleanDisplay = (rawName: string) =>
    rawName.replace(/\s+(FC|CF|AFC)$/i, '').trim();

  return {
    id: `${leagueId}:fd-${String(raw.id)}`,
    externalId: `fd-${String(raw.id)}`,
    leagueId,
    season: seasonYear,
    kickoffIso,
    status,
    authoritativeStatus: canonicalStatus,
    rawProviderStatus,
    homeTeamId: `${leagueId}:fd-${String(raw.homeTeam.id ?? normalizeClubKey(raw.homeTeam.name))}`,
    homeTeamName: cleanDisplay(String(raw.homeTeam.name)),
    homeLogoUrl: raw.homeTeam.crest ? String(raw.homeTeam.crest) : undefined,
    awayTeamId: `${leagueId}:fd-${String(raw.awayTeam.id ?? normalizeClubKey(raw.awayTeam.name))}`,
    awayTeamName: cleanDisplay(String(raw.awayTeam.name)),
    awayLogoUrl: raw.awayTeam.crest ? String(raw.awayTeam.crest) : undefined,
    homeScore,
    awayScore,
    homeHalfScore,
    awayHalfScore,
    venue: undefined,
    provenance: {
      sourceId: 'football-data-v4',
      sourceName: 'Football-Data.org v4 API',
      collectedAt: nowIso,
      updatedAt: nowIso,
      validationStatus,
    },
  };
}

function getDayBucket(iso: string): number {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : 0;
}

export function mergeFootballDataIntoMatchMap(
  matchMap: Map<string, FootballMatch>,
  fdMatches: FootballMatch[],
  nowIso: string,
): { mergedExisting: number; addedNew: number; conflicts: number } {
  const clubIdDirectory = new Map<string, string>();
  const existingByLeagueDay = new Map<
    string,
    Array<{ match: FootballMatch; hKey: string; aKey: string }>
  >();

  for (const m of matchMap.values()) {
    const hKey = normalizeClubKey(m.homeTeamName);
    const aKey = normalizeClubKey(m.awayTeamName);
    if (!m.homeTeamId.includes(':fd-')) {
      clubIdDirectory.set(`${m.leagueId}::${hKey}`, m.homeTeamId);
    }
    if (!m.awayTeamId.includes(':fd-')) {
      clubIdDirectory.set(`${m.leagueId}::${aKey}`, m.awayTeamId);
    }
    const bucket = getDayBucket(m.kickoffIso);
    for (const d of [bucket - 1, bucket, bucket + 1]) {
      const ldKey = `${m.leagueId}::${d}`;
      const arr = existingByLeagueDay.get(ldKey) ?? [];
      arr.push({ match: m, hKey, aKey });
      existingByLeagueDay.set(ldKey, arr);
    }
  }

  let mergedExisting = 0;
  let addedNew = 0;
  let conflicts = 0;

  for (const fd of fdMatches) {
    const hKey = normalizeClubKey(fd.homeTeamName);
    const aKey = normalizeClubKey(fd.awayTeamName);
    const fdDay = getDayBucket(fd.kickoffIso);

    const candidates = existingByLeagueDay.get(`${fd.leagueId}::${fdDay}`) ?? [];
    const existingEntry = candidates.find(
      (c) => clubsMatch(c.hKey, hKey) && clubsMatch(c.aKey, aKey),
    );
    const existing = existingEntry ? matchMap.get(existingEntry.match.id) : undefined;

    if (existing) {
      mergedExisting++;
      const hasConflict =
        existing.status === 'completed' &&
        fd.status === 'completed' &&
        existing.homeScore !== null &&
        existing.awayScore !== null &&
        fd.homeScore !== null &&
        fd.awayScore !== null &&
        (existing.homeScore !== fd.homeScore || existing.awayScore !== fd.awayScore);

      if (hasConflict) {
        conflicts++;
        matchMap.set(existing.id, {
          ...existing,
          homeHalfScore: existing.homeHalfScore ?? fd.homeHalfScore ?? null,
          awayHalfScore: existing.awayHalfScore ?? fd.awayHalfScore ?? null,
          provenance: {
            ...existing.provenance,
            sourceId: 'conflict-espn-footballdata',
            sourceName: 'ESPN / Football-Data.org (Score Conflict)',
            updatedAt: nowIso,
            validationStatus: 'partial',
          },
        });
        continue;
      }

      const dualVerified =
        existing.status === 'completed' &&
        fd.status === 'completed' &&
        existing.homeScore === fd.homeScore &&
        existing.awayScore === fd.awayScore;

      const fdTerminalOrLive =
        fd.status === 'completed' ||
        fd.status === 'live' ||
        fd.status === 'postponed' ||
        fd.status === 'cancelled' ||
        fd.status === 'abandoned';
      const shouldUpgradeStatus = existing.status !== 'completed' && fdTerminalOrLive;

      matchMap.set(existing.id, {
        ...existing,
        status: shouldUpgradeStatus ? fd.status : existing.status,
        authoritativeStatus: shouldUpgradeStatus
          ? fd.authoritativeStatus
          : existing.authoritativeStatus,
        rawProviderStatus: shouldUpgradeStatus
          ? fd.rawProviderStatus
          : existing.rawProviderStatus,
        homeScore: shouldUpgradeStatus && fd.homeScore !== null ? fd.homeScore : existing.homeScore,
        awayScore: shouldUpgradeStatus && fd.awayScore !== null ? fd.awayScore : existing.awayScore,
        homeHalfScore: existing.homeHalfScore ?? fd.homeHalfScore ?? null,
        awayHalfScore: existing.awayHalfScore ?? fd.awayHalfScore ?? null,
        homeLogoUrl: existing.homeLogoUrl ?? fd.homeLogoUrl,
        awayLogoUrl: existing.awayLogoUrl ?? fd.awayLogoUrl,
        provenance: {
          ...existing.provenance,
          sourceId: dualVerified ? 'dual-espn-footballdata' : existing.provenance.sourceId,
          sourceName: dualVerified
            ? 'ESPN + Football-Data.org v4 (Dual Verified)'
            : existing.provenance.sourceName,
          updatedAt: nowIso,
          validationStatus: dualVerified ? 'verified' : existing.provenance.validationStatus,
        },
      });
      continue;
    }

    const unifiedHomeId = clubIdDirectory.get(`${fd.leagueId}::${hKey}`) ?? fd.homeTeamId;
    const unifiedAwayId = clubIdDirectory.get(`${fd.leagueId}::${aKey}`) ?? fd.awayTeamId;
    const newMatch: FootballMatch = {
      ...fd,
      homeTeamId: unifiedHomeId,
      awayTeamId: unifiedAwayId,
    };

    const existingSameFdId = matchMap.get(newMatch.id);
    if (
      existingSameFdId &&
      existingSameFdId.status === 'completed' &&
      existingSameFdId.provenance.validationStatus === 'verified'
    ) {
      continue;
    }

    matchMap.set(newMatch.id, newMatch);
    for (const d of [fdDay - 1, fdDay, fdDay + 1]) {
      const ldKey = `${newMatch.leagueId}::${d}`;
      const arr = existingByLeagueDay.get(ldKey) ?? [];
      arr.push({ match: newMatch, hKey, aKey });
      existingByLeagueDay.set(ldKey, arr);
    }
    addedNew++;
  }

  return { mergedExisting, addedNew, conflicts };
}

export async function fetchFootballDataOrgLeagueMatches(
  leagueId: string,
  apiKey: string,
  timeoutMs = 9000,
): Promise<FootballMatch[]> {
  const code = FOOTBALL_DATA_COMPETITION_CODES[leagueId];
  if (!code || !apiKey) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `https://api.football-data.org/v4/competitions/${code}/matches`,
      {
        signal: controller.signal,
        headers: {
          'X-Auth-Token': apiKey,
          'User-Agent': 'FootballIntelligence/1.0',
          Accept: 'application/json',
        },
      },
    );
    if (!res.ok) {
      throw new Error(`football-data.org HTTP ${res.status} for ${code}`);
    }
    const json = await res.json();
    const nowIso = new Date().toISOString();
    const rawMatches = Array.isArray(json?.matches) ? json.matches : [];
    const parsed: FootballMatch[] = [];
    for (const raw of rawMatches) {
      const m = parseFootballDataMatch(raw, leagueId, nowIso);
      if (m) parsed.push(m);
    }
    return parsed;
  } finally {
    clearTimeout(timer);
  }
}
