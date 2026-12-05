import type { FootballMatch, MatchStatus } from '../engine/types.ts';

export const FOOTBALL_DATA_COMPETITION_CODES: Record<string, string> = {
  'eng.1': 'PL',
  'esp.1': 'PD',
  'ita.1': 'SA',
  'ger.1': 'BL1',
  'fra.1': 'FL1',
  'uefa.champions': 'CL',
};

const CLUB_ALIASES: Record<string, string> = {
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'manchester utd': 'manchester united',
  'man city': 'manchester city',
  'spurs': 'tottenham hotspur',
  'tottenham': 'tottenham hotspur',
  'wolves': 'wolverhampton wanderers',
  'wolverhampton': 'wolverhampton wanderers',
  'newcastle': 'newcastle united',
  'west ham': 'west ham united',
  'brighton': 'brighton hove albion',
  'brighton hove': 'brighton hove albion',
  'nottingham': 'nottingham forest',
  'nottm forest': 'nottingham forest',
  'leeds': 'leeds united',
  'leicester': 'leicester city',
  'ipswich': 'ipswich town',
  'bournemouth': 'afc bournemouth',
  'inter': 'internazionale',
  'inter milan': 'internazionale',
  'internazionale milano': 'internazionale',
  'ac milan': 'milan',
  'as roma': 'roma',
  'ss lazio': 'lazio',
  'hellas verona': 'verona',
  'bayern': 'bayern munich',
  'bayern munchen': 'bayern munich',
  'bayer leverkusen': 'bayer 04 leverkusen',
  'leverkusen': 'bayer 04 leverkusen',
  'borussia dortmund': 'dortmund',
  'bvb': 'dortmund',
  'rb leipzig': 'leipzig',
  'eintracht frankfurt': 'frankfurt',
  'werder bremen': 'bremen',
  'borussia monchengladbach': 'monchengladbach',
  'm gladbach': 'monchengladbach',
  'mainz 05': 'mainz',
  'st pauli': 'pauli',
  'psg': 'paris saint germain',
  'paris sg': 'paris saint germain',
  'olympique lyonnais': 'lyon',
  'olympique marseille': 'marseille',
  'stade rennais': 'rennes',
  'stade brestois': 'brest',
  'atletico madrid': 'atletico de madrid',
  'atleti': 'atletico de madrid',
  'athletic bilbao': 'athletic club',
  'athletic': 'athletic club',
  'real betis': 'betis',
  'real betis balompie': 'betis',
  'celta vigo': 'celta de vigo',
  'deportivo alaves': 'alaves',
};

export function normalizeClubKey(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, ' ')
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(fc|cf|afc|sc|ac|as|ss|ud|sd|rc|rcd|cd|ca|sv|tsv|vfl|vfb|fsv|bsc|ogc|osc|aj|stade|olympique|real|sporting|club)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (CLUB_ALIASES[cleaned]) {
    return CLUB_ALIASES[cleaned];
  }

  const rawAlpha = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’.]/g, ' ')
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return CLUB_ALIASES[rawAlpha] ?? (cleaned || rawAlpha);
}

function clubsMatch(keyA: string, keyB: string): boolean {
  if (keyA === keyB) return true;
  if (keyA.length >= 4 && keyB.length >= 4) {
    if (keyA.includes(keyB) || keyB.includes(keyA)) return true;
  }
  const tokensA = keyA.split(' ').filter((t) => t.length >= 4);
  const tokensB = new Set(keyB.split(' ').filter((t) => t.length >= 4));
  return tokensA.some((t) => tokensB.has(t));
}

export function mapFootballDataStatus(fdStatus?: string): MatchStatus {
  const s = (fdStatus ?? '').toUpperCase();
  if (s === 'IN_PLAY' || s === 'PAUSED' || s === 'LIVE') return 'live';
  if (s === 'FINISHED' || s === 'AWARDED') return 'completed';
  if (s === 'POSTPONED' || s === 'CANCELLED' || s === 'SUSPENDED') return 'postponed';
  return 'scheduled';
}

export function parseFootballDataMatch(
  raw: any,
  leagueId: string,
  nowIso: string,
): FootballMatch | null {
  if (!raw?.id || !raw?.homeTeam?.name || !raw?.awayTeam?.name) return null;

  const status = mapFootballDataStatus(raw.status);
  const fullHome = raw.score?.fullTime?.home;
  const fullAway = raw.score?.fullTime?.away;
  const halfHome = raw.score?.halfTime?.home;
  const halfAway = raw.score?.halfTime?.away;

  const homeScore =
    status !== 'scheduled' && status !== 'postponed' && typeof fullHome === 'number'
      ? fullHome
      : null;
  const awayScore =
    status !== 'scheduled' && status !== 'postponed' && typeof fullAway === 'number'
      ? fullAway
      : null;

  const homeHalfScore =
    status !== 'scheduled' && status !== 'postponed' && typeof halfHome === 'number'
      ? halfHome
      : null;
  const awayHalfScore =
    status !== 'scheduled' && status !== 'postponed' && typeof halfAway === 'number'
      ? halfAway
      : null;

  const kickoffIso = raw.utcDate ? new Date(raw.utcDate).toISOString() : nowIso;
  const seasonYear = raw.season?.startDate
    ? String(raw.season.startDate).slice(0, 4)
    : String(new Date(kickoffIso).getUTCFullYear());

  const validationStatus =
    status === 'completed' && (homeScore === null || awayScore === null)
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
  const ms = new Date(iso).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : 0;
}

export function mergeFootballDataIntoMatchMap(
  matchMap: Map<string, FootballMatch>,
  fdMatches: FootballMatch[],
  nowIso: string,
): { mergedExisting: number; addedNew: number; conflicts: number } {
  // Index existing matches by league + normalized keys so we never duplicate ESPN fixtures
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

      const shouldUpgradeStatus =
        existing.status !== 'completed' && fd.status === 'completed';

      matchMap.set(existing.id, {
        ...existing,
        status: shouldUpgradeStatus ? fd.status : existing.status,
        homeScore: shouldUpgradeStatus ? fd.homeScore : existing.homeScore,
        awayScore: shouldUpgradeStatus ? fd.awayScore : existing.awayScore,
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

    // Unify team IDs with ESPN club IDs when already known in this league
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
