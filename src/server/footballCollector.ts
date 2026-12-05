import fs from 'node:fs';
import path from 'node:path';
import type {
  FootballMatch,
  LeagueInfo,
  LiveTelemetry,
  MatchEventItem,
  MatchStatus,
  TeamStandingRow,
} from '../engine/types.ts';
import {
  fetchFootballDataOrgLeagueMatches,
  mergeFootballDataIntoMatchMap,
} from './footballDataOrg.ts';

export const SUPPORTED_LEAGUES: LeagueInfo[] = [
  {
    id: 'eng.1',
    espnSlug: 'eng.1',
    nameEn: 'Premier League',
    nameAr: 'الدوري الإنجليزي الممتاز',
    countryEn: 'England',
    countryAr: 'إنجلترا',
    tier: 1,
  },
  {
    id: 'esp.1',
    espnSlug: 'esp.1',
    nameEn: 'La Liga',
    nameAr: 'الدوري الإسباني',
    countryEn: 'Spain',
    countryAr: 'إسبانيا',
    tier: 1,
  },
  {
    id: 'ita.1',
    espnSlug: 'ita.1',
    nameEn: 'Serie A',
    nameAr: 'الدوري الإيطالي',
    countryEn: 'Italy',
    countryAr: 'إيطاليا',
    tier: 1,
  },
  {
    id: 'ger.1',
    espnSlug: 'ger.1',
    nameEn: 'Bundesliga',
    nameAr: 'الدوري الألماني',
    countryEn: 'Germany',
    countryAr: 'ألمانيا',
    tier: 1,
  },
  {
    id: 'fra.1',
    espnSlug: 'fra.1',
    nameEn: 'Ligue 1',
    nameAr: 'الدوري الفرنسي',
    countryEn: 'France',
    countryAr: 'فرنسا',
    tier: 1,
  },
  {
    id: 'uefa.champions',
    espnSlug: 'uefa.champions',
    nameEn: 'UEFA Champions League',
    nameAr: 'دوري أبطال أوروبا',
    countryEn: 'Europe',
    countryAr: 'أوروبا',
    tier: 1,
  },
];

export interface CollectedDataset {
  leagues: LeagueInfo[];
  standings: TeamStandingRow[];
  matches: FootballMatch[];
  lastCollectedAt: string;
  sourceErrors: string[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_FILE = path.join(DATA_DIR, 'football_cache.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'FootballIntelligence/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function mapEspnStatus(statusName?: string, state?: string): MatchStatus {
  const s = (statusName ?? '').toUpperCase();
  const st = (state ?? '').toLowerCase();
  if (st === 'in' || s.includes('IN_PROGRESS') || s.includes('HALFTIME') || s.includes('FIRST_HALF') || s.includes('SECOND_HALF')) {
    return 'live';
  }
  if (st === 'post' || s.includes('FULL_TIME') || s.includes('FINAL') || s.includes('RESULT')) {
    return 'completed';
  }
  if (s.includes('POSTPONED') || s.includes('CANCELED') || s.includes('CANCELLED')) {
    return 'postponed';
  }
  return 'scheduled';
}

function parseEspnEvent(ev: any, leagueId: string, nowIso: string): FootballMatch | null {
  const comp = ev?.competitions?.[0];
  const competitors = comp?.competitors;
  if (!Array.isArray(competitors) || competitors.length < 2) return null;

  const home = competitors.find((c: any) => c.homeAway === 'home') ?? competitors[0];
  const away = competitors.find((c: any) => c.homeAway === 'away') ?? competitors[1];
  if (!home?.team || !away?.team) return null;

  const statusObj = comp?.status ?? ev?.status;
  const status = mapEspnStatus(statusObj?.type?.name, statusObj?.type?.state);

  const parseScore = (c: any): number | null => {
    if (status === 'scheduled' || status === 'postponed') return null;
    const raw = typeof c.score === 'object' ? c.score?.value ?? c.score?.displayValue : c.score;
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  };

  const homeScore = parseScore(home);
  const awayScore = parseScore(away);

  const extId = String(ev.id ?? '');
  if (!extId) return null;

  const kickoffIso = ev.date ? new Date(ev.date).toISOString() : nowIso;
  const homeTeamId = `${leagueId}:${String(home.team.id)}`;
  const awayTeamId = `${leagueId}:${String(away.team.id)}`;

  let liveTelemetry: LiveTelemetry | undefined;
  if (status === 'live') {
    const clockStr = String(statusObj?.displayClock ?? '0');
    const minute = Math.max(1, Math.min(120, parseInt(clockStr, 10) || 45));
    liveTelemetry = {
      minute,
      period: String(statusObj?.type?.shortDetail ?? 'LIVE'),
      homeYellowCards: 0,
      awayYellowCards: 0,
      homeRedCards: 0,
      awayRedCards: 0,
      events: [],
      sourceVerified: true,
    };
  }

  let marketOdds: FootballMatch['marketOdds'];
  const espnOdds = comp?.odds?.[0];
  if (espnOdds?.homeTeamOdds?.moneyLine || espnOdds?.details) {
    const mlToDec = (ml: number | undefined): number | null => {
      if (typeof ml !== 'number' || ml === 0) return null;
      return ml > 0 ? Math.round((ml / 100 + 1) * 100) / 100 : Math.round((100 / Math.abs(ml) + 1) * 100) / 100;
    };
    const hDec = mlToDec(espnOdds?.homeTeamOdds?.moneyLine);
    const dDec = mlToDec(espnOdds?.drawOdds?.moneyLine);
    const aDec = mlToDec(espnOdds?.awayTeamOdds?.moneyLine);
    if (hDec && dDec && aDec) {
      marketOdds = {
        provider: String(espnOdds?.provider?.name ?? 'Public Market'),
        homeOdds: hDec,
        drawOdds: dDec,
        awayOdds: aDec,
        capturedAt: nowIso,
      };
    }
  }

  const validationStatus =
    status === 'completed' && (homeScore === null || awayScore === null)
      ? 'partial'
      : 'verified';

  return {
    id: `${leagueId}:${extId}`,
    externalId: extId,
    leagueId,
    season: String(ev.season?.year ?? new Date(kickoffIso).getUTCFullYear()),
    kickoffIso,
    status,
    homeTeamId,
    homeTeamName: String(home.team.displayName ?? home.team.shortDisplayName ?? home.team.name),
    homeLogoUrl: home.team.logo ?? home.team.logos?.[0]?.href,
    awayTeamId,
    awayTeamName: String(away.team.displayName ?? away.team.shortDisplayName ?? away.team.name),
    awayLogoUrl: away.team.logo ?? away.team.logos?.[0]?.href,
    homeScore,
    awayScore,
    venue: comp?.venue?.fullName ? String(comp.venue.fullName) : undefined,
    liveTelemetry,
    marketOdds,
    provenance: {
      sourceId: 'espn-public-soccer',
      sourceName: 'ESPN Public Football Feed',
      collectedAt: nowIso,
      updatedAt: nowIso,
      validationStatus,
    },
  };
}

function mergeMatchPreservingVerified(
  map: Map<string, FootballMatch>,
  incoming: FootballMatch,
): void {
  const existing = map.get(incoming.id);
  if (!existing) {
    map.set(incoming.id, incoming);
    return;
  }
  // Never silently overwrite verified historical scores unless upgrading from scheduled/live
  if (
    existing.status === 'completed' &&
    existing.provenance.validationStatus === 'verified' &&
    existing.homeScore !== null &&
    existing.awayScore !== null
  ) {
    return;
  }
  map.set(incoming.id, {
    ...existing,
    ...incoming,
    provenance: {
      ...incoming.provenance,
      collectedAt: existing.provenance.collectedAt,
    },
  });
}

function formatDateCompact(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export async function collectRealFootballData(existingCache?: CollectedDataset | null): Promise<CollectedDataset> {
  const nowIso = new Date().toISOString();
  const matchMap = new Map<string, FootballMatch>();
  const standingsList: TeamStandingRow[] = [];
  const sourceErrors: string[] = [];

  if (existingCache?.matches) {
    for (const m of existingCache.matches) {
      matchMap.set(m.id, m);
    }
  }

  // Query each supported league in parallel
  await Promise.all(
    SUPPORTED_LEAGUES.map(async (league) => {
      try {
        // 1. Current scoreboard + upcoming 3 days
        const datesToQuery = [0, 1, 2, -1].map((offset) => {
          const d = new Date(Date.now() + offset * 86400000);
          return formatDateCompact(d);
        });

        const scoreboardPromises = datesToQuery.map((dateStr) =>
          fetchJsonWithTimeout(
            `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.espnSlug}/scoreboard?dates=${dateStr}`,
          ).catch(() => null),
        );
        const standingsPromise = fetchJsonWithTimeout(
          `https://site.api.espn.com/apis/v2/sports/soccer/${league.espnSlug}/standings`,
        ).catch(() => null);

        const [standingsJson, ...scoreboards] = await Promise.all([
          standingsPromise,
          ...scoreboardPromises,
        ]);

        for (const sb of scoreboards) {
          if (Array.isArray(sb?.events)) {
            for (const ev of sb.events) {
              const parsed = parseEspnEvent(ev, league.id, nowIso);
              if (parsed) mergeMatchPreservingVerified(matchMap, parsed);
            }
          }
        }

        // 2. Parse standings and fetch season schedule for up to 10 teams per league to build rich historical depth
        const entries = standingsJson?.children?.[0]?.standings?.entries ?? [];
        const teamIdsForSchedule: string[] = [];
        for (let idx = 0; idx < entries.length; idx++) {
          const entry = entries[idx];
          const t = entry?.team;
          if (!t?.id) continue;
          const rawId = String(t.id);
          teamIdsForSchedule.push(rawId);

          const statVal = (name: string) => {
            const st = entry.stats?.find((s: any) => s.name === name);
            return Number(st?.value ?? 0);
          };

          standingsList.push({
            teamId: `${league.id}:${rawId}`,
            teamName: String(t.displayName ?? t.name),
            shortName: String(t.shortDisplayName ?? t.abbreviation ?? t.name),
            leagueId: league.id,
            rank: statVal('rank') || idx + 1,
            played: statVal('gamesPlayed'),
            wins: statVal('wins'),
            draws: statVal('ties'),
            losses: statVal('losses'),
            goalsFor: statVal('pointsFor'),
            goalsAgainst: statVal('pointsAgainst'),
            goalDifference: statVal('pointDifferential'),
            points: statVal('points'),
            logoUrl: t.logos?.[0]?.href,
            provenance: {
              sourceId: 'espn-public-standings',
              sourceName: 'ESPN Public Standings',
              collectedAt: nowIso,
              updatedAt: nowIso,
              validationStatus: 'verified',
            },
          });
        }

        // Fetch full season schedules (completed + upcoming fixtures) for top 10 teams (or all teams in smaller batches)
        const targetTeams = teamIdsForSchedule.slice(0, 12);
        await Promise.all(
          targetTeams.map(async (rawTeamId) => {
            try {
              const sched = await fetchJsonWithTimeout(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.espnSlug}/teams/${rawTeamId}/schedule`,
                7000,
              );
              if (Array.isArray(sched?.events)) {
                for (const ev of sched.events) {
                  const parsed = parseEspnEvent(ev, league.id, nowIso);
                  if (parsed) mergeMatchPreservingVerified(matchMap, parsed);
                }
              }
              const upcomingSched = await fetchJsonWithTimeout(
                `https://site.api.espn.com/apis/site/v2/sports/soccer/${league.espnSlug}/teams/${rawTeamId}/schedule?fixture=true`,
                7000,
              ).catch(() => null);
              if (Array.isArray(upcomingSched?.events)) {
                for (const ev of upcomingSched.events) {
                  const parsed = parseEspnEvent(ev, league.id, nowIso);
                  if (parsed) mergeMatchPreservingVerified(matchMap, parsed);
                }
              }
            } catch {
              // Skip individual team schedule timeout silently
            }
          }),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sourceErrors.push(`${league.id}: ${msg}`);
      }
    }),
  );

  // Secondary cross-verified enrichment from football-data.org v4 when configured
  const fdApiKey = process.env.FOOTBALL_DATA_API_KEY?.trim();
  if (fdApiKey) {
    for (const league of SUPPORTED_LEAGUES) {
      try {
        const fdMatches = await fetchFootballDataOrgLeagueMatches(league.id, fdApiKey);
        if (fdMatches.length > 0) {
          mergeFootballDataIntoMatchMap(matchMap, fdMatches, nowIso);
        }
        // Small stagger to stay safely inside football-data.org free-tier 10 req/min limit
        await new Promise((r) => setTimeout(r, 200));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sourceErrors.push(`football-data:${league.id}: ${msg}`);
      }
    }
  }

  // Deduplicate & sort matches chronologically
  const matches = Array.from(matchMap.values()).sort(
    (a, b) => new Date(a.kickoffIso).getTime() - new Date(b.kickoffIso).getTime(),
  );

  const finalStandings =
    standingsList.length > 0 ? standingsList : existingCache?.standings ?? [];

  const dataset: CollectedDataset = {
    leagues: SUPPORTED_LEAGUES,
    standings: finalStandings,
    matches,
    lastCollectedAt: nowIso,
    sourceErrors,
  };

  try {
    ensureDataDir();
    fs.writeFileSync(CACHE_FILE, JSON.stringify(dataset, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to write football cache:', err);
  }

  return dataset;
}

export function loadCachedDataset(): CollectedDataset | null {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw = fs.readFileSync(CACHE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as CollectedDataset;
      if (Array.isArray(parsed.matches) && parsed.matches.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to read football cache:', err);
  }
  return null;
}

export async function fetchMatchTelemetrySummary(
  leagueId: string,
  externalEventId: string,
): Promise<{
  liveTelemetry: LiveTelemetry;
  homeHalfScore: number | null;
  awayHalfScore: number | null;
  sourceVerified: boolean;
}> {
  const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueId}/summary?event=${encodeURIComponent(externalEventId)}`;
  const d = await fetchJsonWithTimeout(url, 8000);

  const headerComp = d?.header?.competitions?.[0];
  const competitors = headerComp?.competitors ?? [];
  const homeComp = competitors.find((c: any) => c.homeAway === 'home') ?? competitors[0];
  const awayComp = competitors.find((c: any) => c.homeAway === 'away') ?? competitors[1];
  const homeTeamId = String(homeComp?.team?.id ?? '');

  const boxTeams = d?.boxscore?.teams ?? [];
  const homeBox = boxTeams.find((t: any) => String(t.team?.id) === homeTeamId) ?? boxTeams[0];
  const awayBox = boxTeams.find((t: any) => String(t.team?.id) !== homeTeamId) ?? boxTeams[1];

  const getStat = (box: any, name: string): number | undefined => {
    const item = box?.statistics?.find((s: any) => s.name === name);
    if (!item) return undefined;
    const v = parseFloat(String(item.displayValue ?? '').replace('%', ''));
    return Number.isFinite(v) ? v : undefined;
  };

  const events: MatchEventItem[] = [];
  if (Array.isArray(d?.keyEvents)) {
    for (let i = 0; i < d.keyEvents.length; i++) {
      const ke = d.keyEvents[i];
      const typeText = String(ke?.type?.text ?? '').toLowerCase();
      let type: MatchEventItem['type'] = 'other';
      if (ke?.scoringPlay || typeText.includes('goal')) type = 'goal';
      else if (typeText.includes('red card')) type = 'red_card';
      else if (typeText.includes('yellow card')) type = 'yellow_card';
      else if (typeText.includes('substitution')) type = 'substitution';
      if (type === 'other') continue;

      const minute = parseInt(String(ke?.clock?.displayValue ?? '0'), 10) || 0;
      const evTeamId = String(ke?.team?.id ?? '');
      const teamSide: 'home' | 'away' = evTeamId === homeTeamId ? 'home' : 'away';
      const playerName = String(
        ke?.participants?.[0]?.athlete?.displayName ?? ke?.shortText ?? ke?.text ?? 'Player',
      );
      events.push({
        id: String(ke?.id ?? `ev-${i}`),
        minute,
        type,
        teamSide,
        playerName,
        detail: String(ke?.type?.text ?? ''),
      });
    }
  }

  const clockVal = parseInt(String(headerComp?.status?.displayClock ?? '0'), 10) || 0;
  const period = String(headerComp?.status?.type?.shortDetail ?? 'FT');

  return {
    liveTelemetry: {
      minute: clockVal,
      period,
      homePossession: getStat(homeBox, 'possessionPct'),
      awayPossession: getStat(awayBox, 'possessionPct'),
      homeShots: getStat(homeBox, 'totalShots'),
      awayShots: getStat(awayBox, 'totalShots'),
      homeShotsOnTarget: getStat(homeBox, 'shotsOnTarget'),
      awayShotsOnTarget: getStat(awayBox, 'shotsOnTarget'),
      homeCorners: getStat(homeBox, 'wonCorners'),
      awayCorners: getStat(awayBox, 'wonCorners'),
      homeYellowCards: getStat(homeBox, 'yellowCards') ?? 0,
      awayYellowCards: getStat(awayBox, 'yellowCards') ?? 0,
      homeRedCards: getStat(homeBox, 'redCards') ?? 0,
      awayRedCards: getStat(awayBox, 'redCards') ?? 0,
      events,
      sourceVerified: true,
    },
    homeHalfScore: null,
    awayHalfScore: null,
    sourceVerified: true,
  };
}
