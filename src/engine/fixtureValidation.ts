import { clubsMatch, normalizeClubKey } from './clubIdentity.ts';
import type {
  CanonicalFixtureStatus,
  FootballMatch,
  MatchStatus,
} from './types.ts';

export const VALID_LEAGUE_IDS = new Set<string>([
  'eng.1',
  'esp.1',
  'ita.1',
  'ger.1',
  'fra.1',
  'uefa.champions',
]);

/** Max time after scheduled kickoff before a still-SCHEDULED/TIMED match is considered stale/unknown (15 minutes). */
export const SCHEDULED_STALE_GRACE_MS = 15 * 60 * 1000;
/** Max duration a LIVE fixture can run after kickoff before being flagged stale/unknown (4 hours). */
export const LIVE_STALE_MAX_MS = 4 * 60 * 60 * 1000;
/** Cache age after which overview triggers background or lazy refresh (10 minutes). */
export const CACHE_STALE_TTL_MS = 10 * 60 * 1000;

export function toLegacyMatchStatus(status: CanonicalFixtureStatus): MatchStatus {
  switch (status) {
    case 'SCHEDULED':
      return 'scheduled';
    case 'TIMED':
      return 'timed';
    case 'LIVE':
      return 'live';
    case 'FINISHED':
      return 'completed';
    case 'POSTPONED':
      return 'postponed';
    case 'CANCELLED':
      return 'cancelled';
    case 'ABANDONED':
      return 'abandoned';
    case 'UNKNOWN':
    default:
      return 'unknown';
  }
}

export function fromLegacyMatchStatus(
  status?: string,
  authoritative?: CanonicalFixtureStatus,
): CanonicalFixtureStatus {
  if (authoritative) return authoritative;
  const s = (status ?? '').toLowerCase();
  if (s === 'scheduled') return 'SCHEDULED';
  if (s === 'timed') return 'TIMED';
  if (s === 'live') return 'LIVE';
  if (s === 'completed' || s === 'finished') return 'FINISHED';
  if (s === 'postponed') return 'POSTPONED';
  if (s === 'cancelled' || s === 'canceled') return 'CANCELLED';
  if (s === 'abandoned' || s === 'suspended') return 'ABANDONED';
  return 'UNKNOWN';
}

/**
 * Authoritative ESPN status mapping. Unrecognized/missing statuses return UNKNOWN (never SCHEDULED).
 */
export function mapEspnCanonicalStatus(
  statusName?: string,
  state?: string,
  hasValidKickoff = true,
): CanonicalFixtureStatus {
  if (!hasValidKickoff) return 'UNKNOWN';
  const s = (statusName ?? '').trim().toUpperCase();
  const st = (state ?? '').trim().toLowerCase();

  if (
    s.includes('ABANDONED') ||
    s.includes('SUSPENDED') ||
    s.includes('INTERRUPTED')
  ) {
    return 'ABANDONED';
  }
  if (s.includes('CANCELED') || s.includes('CANCELLED')) {
    return 'CANCELLED';
  }
  if (s.includes('POSTPONED') || s.includes('DELAYED')) {
    return 'POSTPONED';
  }
  if (
    st === 'in' ||
    s.includes('IN_PROGRESS') ||
    s.includes('HALFTIME') ||
    s.includes('FIRST_HALF') ||
    s.includes('SECOND_HALF') ||
    s.includes('EXTRA_TIME') ||
    s.includes('PENALTIES') ||
    s === 'LIVE'
  ) {
    return 'LIVE';
  }
  if (
    st === 'post' ||
    s.includes('FULL_TIME') ||
    s.includes('FINAL') ||
    s.includes('RESULT') ||
    s.includes('FINISHED') ||
    s.includes('END_OF_MATCH')
  ) {
    return 'FINISHED';
  }
  if (s === 'STATUS_TIMED' || s === 'TIMED') {
    return 'TIMED';
  }
  if (st === 'pre' || s.includes('SCHEDULED') || s === 'PRE') {
    return 'SCHEDULED';
  }
  return 'UNKNOWN';
}

/**
 * Authoritative Football-Data.org v4 status mapping. Unrecognized/missing statuses return UNKNOWN.
 */
export function mapFootballDataCanonicalStatus(
  fdStatus?: string,
  hasValidKickoff = true,
): CanonicalFixtureStatus {
  if (!hasValidKickoff) return 'UNKNOWN';
  const s = (fdStatus ?? '').trim().toUpperCase();
  switch (s) {
    case 'SCHEDULED':
      return 'SCHEDULED';
    case 'TIMED':
      return 'TIMED';
    case 'IN_PLAY':
    case 'PAUSED':
    case 'LIVE':
      return 'LIVE';
    case 'FINISHED':
    case 'AWARDED':
      return 'FINISHED';
    case 'POSTPONED':
      return 'POSTPONED';
    case 'CANCELLED':
    case 'CANCELED':
      return 'CANCELLED';
    case 'SUSPENDED':
    case 'ABANDONED':
    case 'INTERRUPTED':
      return 'ABANDONED';
    default:
      return 'UNKNOWN';
  }
}

export function parseValidUtcIso(rawDate: unknown): {
  valid: boolean;
  utcIso: string;
  epochMs: number;
} {
  if (typeof rawDate !== 'string' || !rawDate.trim()) {
    return { valid: false, utcIso: '', epochMs: NaN };
  }
  const ms = Date.parse(rawDate);
  if (!Number.isFinite(ms)) {
    return { valid: false, utcIso: '', epochMs: NaN };
  }
  // Reject implausible dates (pre-2020 or >2 years ahead)
  const minMs = Date.UTC(2020, 0, 1);
  const maxMs = Date.now() + 730 * 86_400_000;
  if (ms < minMs || ms > maxMs) {
    return { valid: false, utcIso: '', epochMs: NaN };
  }
  return { valid: true, utcIso: new Date(ms).toISOString(), epochMs: ms };
}

export interface FixtureValidationResult {
  validIds: boolean;
  validTimestamp: boolean;
  canonicalStatus: CanonicalFixtureStatus;
  stale: boolean;
  reason?: string;
}

/**
 * Validates IDs, kickoff UTC timestamp, and authoritative status vs wall clock.
 * Never fabricates scores or promotes stale/unverified scheduled matches as confirmed upcoming.
 */
export function validateFixtureState(
  match: FootballMatch,
  nowMs: number = Date.now(),
): FixtureValidationResult {
  const validCompetition = VALID_LEAGUE_IDS.has(match.leagueId);
  const validFixtureId = Boolean(match.id?.trim() && match.externalId?.trim());
  const validTeams =
    Boolean(match.homeTeamId?.trim()) &&
    Boolean(match.awayTeamId?.trim()) &&
    Boolean(match.homeTeamName?.trim()) &&
    Boolean(match.awayTeamName?.trim()) &&
    match.homeTeamId !== match.awayTeamId &&
    normalizeClubKey(match.homeTeamName) !== normalizeClubKey(match.awayTeamName);

  if (!validCompetition || !validFixtureId || !validTeams) {
    return {
      validIds: false,
      validTimestamp: false,
      canonicalStatus: 'UNKNOWN',
      stale: false,
      reason: 'invalid_ids',
    };
  }

  const parsedTs = parseValidUtcIso(match.kickoffIso);
  if (!parsedTs.valid) {
    return {
      validIds: true,
      validTimestamp: false,
      canonicalStatus: 'UNKNOWN',
      stale: true,
      reason: 'invalid_kickoff_timestamp',
    };
  }

  const baseStatus = fromLegacyMatchStatus(match.status, match.authoritativeStatus);

  // If FINISHED, must have verified scores
  if (baseStatus === 'FINISHED') {
    if (
      typeof match.homeScore !== 'number' ||
      typeof match.awayScore !== 'number' ||
      !Number.isFinite(match.homeScore) ||
      !Number.isFinite(match.awayScore) ||
      match.homeScore < 0 ||
      match.awayScore < 0
    ) {
      return {
        validIds: true,
        validTimestamp: true,
        canonicalStatus: 'UNKNOWN',
        stale: true,
        reason: 'finished_without_valid_score',
      };
    }
    return {
      validIds: true,
      validTimestamp: true,
      canonicalStatus: 'FINISHED',
      stale: false,
    };
  }

  // Non-active terminal/exception statuses keep their authoritative classification
  if (
    baseStatus === 'POSTPONED' ||
    baseStatus === 'CANCELLED' ||
    baseStatus === 'ABANDONED'
  ) {
    return {
      validIds: true,
      validTimestamp: true,
      canonicalStatus: baseStatus,
      stale: false,
    };
  }

  // Detect stale SCHEDULED/TIMED fixtures whose kickoff + grace period has elapsed
  if (baseStatus === 'SCHEDULED' || baseStatus === 'TIMED') {
    if (parsedTs.epochMs + SCHEDULED_STALE_GRACE_MS <= nowMs) {
      return {
        validIds: true,
        validTimestamp: true,
        canonicalStatus: 'UNKNOWN',
        stale: true,
        reason: 'kickoff_elapsed_without_provider_update',
      };
    }
    // Defensive check: a scheduled fixture must not already carry finished scores
    if (match.homeScore !== null || match.awayScore !== null) {
      return {
        validIds: true,
        validTimestamp: true,
        canonicalStatus: 'UNKNOWN',
        stale: true,
        reason: 'scheduled_has_scores',
      };
    }
    return {
      validIds: true,
      validTimestamp: true,
      canonicalStatus: baseStatus,
      stale: false,
    };
  }

  // LIVE fixture stale safeguard (>4h after kickoff)
  if (baseStatus === 'LIVE') {
    if (parsedTs.epochMs + LIVE_STALE_MAX_MS <= nowMs) {
      return {
        validIds: true,
        validTimestamp: true,
        canonicalStatus: 'UNKNOWN',
        stale: true,
        reason: 'live_exceeded_max_duration',
      };
    }
    return {
      validIds: true,
      validTimestamp: true,
      canonicalStatus: 'LIVE',
      stale: false,
    };
  }

  return {
    validIds: true,
    validTimestamp: true,
    canonicalStatus: 'UNKNOWN',
    stale: true,
    reason: 'unverified_provider_status',
  };
}

/**
 * Returns true ONLY for verified pre-kickoff fixtures strictly allowed inside Upcoming Predictions.
 * Excludes FINISHED, LIVE, POSTPONED, CANCELLED, ABANDONED, UNKNOWN, stale, or invalid IDs/timestamps.
 */
export function isUpcomingConfirmedFixture(
  match: FootballMatch,
  nowMs: number = Date.now(),
): boolean {
  const check = validateFixtureState(match, nowMs);
  if (!check.validIds || !check.validTimestamp || check.stale) {
    return false;
  }
  if (check.canonicalStatus !== 'SCHEDULED' && check.canonicalStatus !== 'TIMED') {
    return false;
  }
  const kickoffMs = Date.parse(match.kickoffIso);
  return kickoffMs > nowMs && match.homeScore === null && match.awayScore === null;
}

export function isConfirmedLiveFixture(
  match: FootballMatch,
  nowMs: number = Date.now(),
): boolean {
  const check = validateFixtureState(match, nowMs);
  return check.validIds && check.validTimestamp && !check.stale && check.canonicalStatus === 'LIVE';
}

export function isCompletedVerifiedFixture(match: FootballMatch): boolean {
  const check = validateFixtureState(match, Date.now());
  return (
    check.validIds &&
    check.validTimestamp &&
    check.canonicalStatus === 'FINISHED' &&
    typeof match.homeScore === 'number' &&
    typeof match.awayScore === 'number'
  );
}

/**
 * Normalizes team IDs using ESPN canonical club directory and collapses duplicate fixtures
 * across providers or repeated IDs without altering valid scores.
 */
export function normalizeAndDeduplicateMatches(
  rawMatches: FootballMatch[],
  nowMs: number = Date.now(),
): {
  matches: FootballMatch[];
  duplicatesRemoved: number;
  invalidDropped: number;
  staleCount: number;
} {
  // Build authoritative ESPN teamId directory keyed by league + normalized club key
  const espnTeamIdByClub = new Map<string, string>();
  for (const m of rawMatches) {
    if (!m.leagueId || !m.homeTeamName || !m.awayTeamName) continue;
    if (!m.homeTeamId.includes(':fd-')) {
      espnTeamIdByClub.set(`${m.leagueId}::${normalizeClubKey(m.homeTeamName)}`, m.homeTeamId);
    }
    if (!m.awayTeamId.includes(':fd-')) {
      espnTeamIdByClub.set(`${m.leagueId}::${normalizeClubKey(m.awayTeamName)}`, m.awayTeamId);
    }
  }

  let invalidDropped = 0;
  let staleCount = 0;
  let duplicatesRemoved = 0;

  const normalizedList: FootballMatch[] = [];
  for (const m of rawMatches) {
    const hKey = normalizeClubKey(m.homeTeamName ?? '');
    const aKey = normalizeClubKey(m.awayTeamName ?? '');
    const unifiedHomeId = espnTeamIdByClub.get(`${m.leagueId}::${hKey}`) ?? m.homeTeamId;
    const unifiedAwayId = espnTeamIdByClub.get(`${m.leagueId}::${aKey}`) ?? m.awayTeamId;

    const candidate: FootballMatch = {
      ...m,
      homeTeamId: unifiedHomeId,
      awayTeamId: unifiedAwayId,
    };

    const validation = validateFixtureState(candidate, nowMs);
    if (!validation.validIds || !validation.validTimestamp) {
      invalidDropped++;
      continue;
    }
    if (validation.stale) staleCount++;

    const utcIso = new Date(Date.parse(candidate.kickoffIso)).toISOString();
    normalizedList.push({
      ...candidate,
      kickoffIso: utcIso,
      authoritativeStatus: validation.canonicalStatus,
      status: toLegacyMatchStatus(validation.canonicalStatus),
      statusReason: validation.reason ?? candidate.statusReason,
    });
  }

  const deduped: FootballMatch[] = [];
  const scorePriority = (m: FootballMatch): number => {
    let score = 0;
    if (!m.id.includes(':fd-')) score += 10;
    if (m.provenance.sourceId === 'dual-espn-footballdata') score += 20;
    if (m.authoritativeStatus === 'FINISHED') score += 8;
    else if (m.authoritativeStatus === 'LIVE') score += 6;
    else if (m.authoritativeStatus === 'TIMED' || m.authoritativeStatus === 'SCHEDULED') score += 4;
    if (m.provenance.validationStatus === 'verified') score += 3;
    return score;
  };

  const byId = new Map<string, number>();
  const bySignatureIndex = new Map<string, number[]>();

  for (const m of normalizedList) {
    // 1. Exact ID match
    const existingByIdIdx = byId.get(m.id);
    if (existingByIdIdx !== undefined) {
      duplicatesRemoved++;
      if (scorePriority(m) > scorePriority(deduped[existingByIdIdx])) {
        deduped[existingByIdIdx] = m;
      }
      continue;
    }

    // 2. Semantic duplicate within ±36h for same league + same home/away club pair
    const hKey = normalizeClubKey(m.homeTeamName);
    const aKey = normalizeClubKey(m.awayTeamName);
    const dayBucket = Math.floor(Date.parse(m.kickoffIso) / 86_400_000);
    let matchedIdx: number | undefined;

    for (const d of [dayBucket - 1, dayBucket, dayBucket + 1]) {
      const bucketIndices = bySignatureIndex.get(`${m.leagueId}::${d}`);
      if (!bucketIndices) continue;
      for (const idx of bucketIndices) {
        const prev = deduped[idx];
        const diffMs = Math.abs(Date.parse(m.kickoffIso) - Date.parse(prev.kickoffIso));
        if (
          diffMs <= 36 * 3600 * 1000 &&
          clubsMatch(hKey, normalizeClubKey(prev.homeTeamName)) &&
          clubsMatch(aKey, normalizeClubKey(prev.awayTeamName))
        ) {
          matchedIdx = idx;
          break;
        }
      }
      if (matchedIdx !== undefined) break;
    }

    if (matchedIdx !== undefined) {
      duplicatesRemoved++;
      const prev = deduped[matchedIdx];
      // Merge best information (preserve dual verification or scores if compatible)
      const winner = scorePriority(m) >= scorePriority(prev) ? m : prev;
      const other = winner === m ? prev : m;
      deduped[matchedIdx] = {
        ...winner,
        homeHalfScore: winner.homeHalfScore ?? other.homeHalfScore ?? null,
        awayHalfScore: winner.awayHalfScore ?? other.awayHalfScore ?? null,
        homeLogoUrl: winner.homeLogoUrl ?? other.homeLogoUrl,
        awayLogoUrl: winner.awayLogoUrl ?? other.awayLogoUrl,
        marketOdds: winner.marketOdds ?? other.marketOdds,
      };
      byId.set(m.id, matchedIdx);
      continue;
    }

    const newIdx = deduped.length;
    deduped.push(m);
    byId.set(m.id, newIdx);
    for (const d of [dayBucket - 1, dayBucket, dayBucket + 1]) {
      const key = `${m.leagueId}::${d}`;
      const list = bySignatureIndex.get(key) ?? [];
      list.push(newIdx);
      bySignatureIndex.set(key, list);
    }
  }

  deduped.sort((a, b) => Date.parse(a.kickoffIso) - Date.parse(b.kickoffIso));
  return { matches: deduped, duplicatesRemoved, invalidDropped, staleCount };
}

/**
 * Determines whether the cached dataset is stale and needs an automatic provider refresh.
 */
export function needsCacheRefresh(
  lastCollectedAt: string | undefined,
  matches: FootballMatch[],
  nowMs: number = Date.now(),
  ttlMs: number = CACHE_STALE_TTL_MS,
): { stale: boolean; reason: string } {
  const collectedMs = lastCollectedAt ? Date.parse(lastCollectedAt) : NaN;
  if (!Number.isFinite(collectedMs) || nowMs - collectedMs > ttlMs) {
    return { stale: true, reason: 'cache_ttl_expired' };
  }
  for (const m of matches) {
    const v = validateFixtureState(m, nowMs);
    if (v.stale && (v.reason === 'kickoff_elapsed_without_provider_update' || v.reason === 'live_exceeded_max_duration')) {
      return { stale: true, reason: `${m.id}:${v.reason}` };
    }
  }
  return { stale: false, reason: 'fresh' };
}
