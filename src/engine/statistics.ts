import { normalizeClubKey } from './clubIdentity.ts';
import { fromLegacyMatchStatus } from './fixtureValidation.ts';
import {
  buildMatchFeatureVector,
  predictLogisticProbs,
  type TrainedLogisticModel,
} from './mlModel.ts';
import type {
  FootballMatch,
  MatchPrediction,
  ModelParameters,
  MostLikelyOutcome,
  OddsComparisonResult,
  OutcomeCode,
  ScorelineProbability,
  TeamAnalysisProfile,
  WindowMetrics,
} from './types.ts';

export const DEFAULT_CHAMPION_PARAMS: ModelParameters = {
  version: 'v1.3-dixon-coles-selective',
  rho: -0.11,
  homeAdvantageElo: 35,
  homeGoalBoost: 1.12,
  eloBlendWeight: 0.3,
  timeDecayHalfLifeDays: 75,
  shrinkagePriorMatches: 3,
};

export const BASELINE_POISSON_PARAMS: ModelParameters = {
  version: 'v1.0-poisson-base',
  rho: 0,
  homeAdvantageElo: 50,
  homeGoalBoost: 1.12,
  eloBlendWeight: 0,
  timeDecayHalfLifeDays: 3650,
  shrinkagePriorMatches: 4,
};

export const ELO_BLENDED_PARAMS: ModelParameters = {
  version: 'v1.1-elo-blended',
  rho: 0,
  homeAdvantageElo: 60,
  homeGoalBoost: 1.13,
  eloBlendWeight: 0.3,
  timeDecayHalfLifeDays: 120,
  shrinkagePriorMatches: 5,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundTo(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/**
 * Exact 1X2 normalization using Hamilton largest-remainder method in 10,000 basis points.
 * Guarantees homeWinProb + drawProb + awayWinProb === 1.0 exactly with zero negative values.
 */
export function normalizeProbabilityTriple(
  rawHome: number,
  rawDraw: number,
  rawAway: number,
): { homeWinProb: number; drawProb: number; awayWinProb: number } {
  const h = Number.isFinite(rawHome) && rawHome > 0 ? rawHome : 0;
  const d = Number.isFinite(rawDraw) && rawDraw > 0 ? rawDraw : 0;
  const a = Number.isFinite(rawAway) && rawAway > 0 ? rawAway : 0;
  const sum = h + d + a;

  const weights =
    sum > 0 ? [h / sum, d / sum, a / sum] : [0.45, 0.27, 0.28];

  const TOTAL_BP = 10_000;
  const exactBp = weights.map((w) => w * TOTAL_BP);
  const floored = exactBp.map((v) => Math.floor(v));
  let remainder = TOTAL_BP - (floored[0] + floored[1] + floored[2]);

  const order = exactBp
    .map((v, idx) => ({ idx, frac: v - floored[idx] }))
    .sort((x, y) => y.frac - x.frac);

  for (let i = 0; i < order.length && remainder > 0; i++) {
    floored[order[i].idx] += 1;
    remainder -= 1;
  }

  return {
    homeWinProb: floored[0] / TOTAL_BP,
    drawProb: floored[1] / TOTAL_BP,
    awayWinProb: floored[2] / TOTAL_BP,
  };
}

/**
 * Identifies the single highest 1X2 probability outcome automatically.
 * Explicitly returns 'DRAW' whenever drawProb is highest (instead of defaulting to a team).
 */
export function deriveMostLikelyOutcome(
  homeWinProb: number,
  drawProb: number,
  awayWinProb: number,
): {
  mostLikelyOutcome: MostLikelyOutcome;
  mostLikelyProb: number;
  outcomeCode: OutcomeCode;
} {
  if (drawProb >= homeWinProb && drawProb >= awayWinProb) {
    return {
      mostLikelyOutcome: 'DRAW',
      mostLikelyProb: drawProb,
      outcomeCode: 'D',
    };
  }
  if (homeWinProb >= awayWinProb) {
    return {
      mostLikelyOutcome: 'HOME_WIN',
      mostLikelyProb: homeWinProb,
      outcomeCode: 'H',
    };
  }
  return {
    mostLikelyOutcome: 'AWAY_WIN',
    mostLikelyProb: awayWinProb,
    outcomeCode: 'A',
  };
}

export function poissonPmf(k: number, lambda: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0;
  let fact = 1;
  for (let i = 2; i <= k; i++) fact *= i;
  return (Math.pow(lambda, k) * Math.exp(-lambda)) / fact;
}

/**
 * Dixon-Coles low-score correlation adjustment tau(i, j, lambda, mu, rho).
 */
export function dixonColesTau(
  i: number,
  j: number,
  lambda: number,
  mu: number,
  rho: number,
): number {
  if (i === 0 && j === 0) return Math.max(0.01, 1 - lambda * mu * rho);
  if (i === 0 && j === 1) return Math.max(0.01, 1 + lambda * rho);
  if (i === 1 && j === 0) return Math.max(0.01, 1 + mu * rho);
  if (i === 1 && j === 1) return Math.max(0.01, 1 - rho);
  return 1;
}

function isSameClubSide(
  matchTeamId: string,
  matchTeamName: string,
  matchLeagueId: string,
  targetTeamId: string,
  targetClubKey: string,
  targetLeagueId: string,
): boolean {
  if (matchTeamId === targetTeamId) return true;
  return (
    Boolean(targetClubKey) &&
    matchLeagueId === targetLeagueId &&
    normalizeClubKey(matchTeamName) === targetClubKey
  );
}

export function computeChronologicalEloMap(
  completedMatches: FootballMatch[],
  params: ModelParameters,
): Map<string, number> {
  const elo = new Map<string, number>();
  const sorted = [...completedMatches]
    .filter(
      (m) =>
        m.status === 'completed' &&
        typeof m.homeScore === 'number' &&
        typeof m.awayScore === 'number' &&
        Number.isFinite(Date.parse(m.kickoffIso)),
    )
    .sort((a, b) => Date.parse(a.kickoffIso) - Date.parse(b.kickoffIso));

  for (const m of sorted) {
    const rH = elo.get(m.homeTeamId) ?? 1500;
    const rA = elo.get(m.awayTeamId) ?? 1500;
    const hs = m.homeScore ?? 0;
    const as = m.awayScore ?? 0;

    const expH = 1 / (1 + Math.pow(10, (rA - (rH + params.homeAdvantageElo)) / 400));
    const actualH = hs > as ? 1 : hs === as ? 0.5 : 0;
    const goalDiff = Math.abs(hs - as);
    const movMultiplier =
      goalDiff <= 1
        ? 1
        : Math.log(goalDiff + 1) * (2.2 / ((hs > as ? rH - rA : rA - rH) * 0.001 + 2.2));
    const kFactor = 24 * movMultiplier;

    elo.set(m.homeTeamId, rH + kFactor * (actualH - expH));
    elo.set(m.awayTeamId, rA + kFactor * (1 - actualH - (1 - expH)));
  }

  return elo;
}

function summarizeWindow(
  teamId: string,
  teamClubKey: string,
  leagueId: string,
  matches: FootballMatch[],
  eloMap: Map<string, number>,
): WindowMetrics {
  if (matches.length === 0) {
    return {
      matchesCount: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsScoredAvg: 0,
      goalsConcededAvg: 0,
      pointsPerGame: 0,
      avgOpponentElo: 1500,
      formString: '',
    };
  }

  let wins = 0;
  let draws = 0;
  let losses = 0;
  let gf = 0;
  let ga = 0;
  let oppEloSum = 0;
  const formChars: string[] = [];

  for (const m of matches) {
    const isHome = isSameClubSide(
      m.homeTeamId,
      m.homeTeamName,
      m.leagueId,
      teamId,
      teamClubKey,
      leagueId,
    );
    const scored = (isHome ? m.homeScore : m.awayScore) ?? 0;
    const conceded = (isHome ? m.awayScore : m.homeScore) ?? 0;
    const oppId = isHome ? m.awayTeamId : m.homeTeamId;
    oppEloSum += eloMap.get(oppId) ?? 1500;

    gf += scored;
    ga += conceded;
    if (scored > conceded) {
      wins++;
      formChars.push('W');
    } else if (scored === conceded) {
      draws++;
      formChars.push('D');
    } else {
      losses++;
      formChars.push('L');
    }
  }

  const n = matches.length;
  return {
    matchesCount: n,
    wins,
    draws,
    losses,
    goalsScoredAvg: roundTo(gf / n, 2),
    goalsConcededAvg: roundTo(ga / n, 2),
    pointsPerGame: roundTo((wins * 3 + draws) / n, 2),
    avgOpponentElo: Math.round(oppEloSum / n),
    formString: formChars.join(''),
  };
}

export function buildTeamProfile(
  teamId: string,
  teamName: string,
  leagueId: string,
  priorMatches: FootballMatch[],
  referenceIso: string,
  params: ModelParameters = DEFAULT_CHAMPION_PARAMS,
  eloMapInput?: Map<string, number>,
): TeamAnalysisProfile {
  const refMs = Date.parse(referenceIso);
  const safeRefMs = Number.isFinite(refMs) ? refMs : Date.now();
  const teamClubKey = normalizeClubKey(teamName);

  const completedPrior = priorMatches
    .filter(
      (m) =>
        m.status === 'completed' &&
        typeof m.homeScore === 'number' &&
        typeof m.awayScore === 'number' &&
        Date.parse(m.kickoffIso) < safeRefMs,
    )
    .sort((a, b) => Date.parse(b.kickoffIso) - Date.parse(a.kickoffIso));

  const eloMap = eloMapInput ?? computeChronologicalEloMap(completedPrior, params);
  const teamMatches = completedPrior.filter(
    (m) =>
      isSameClubSide(m.homeTeamId, m.homeTeamName, m.leagueId, teamId, teamClubKey, leagueId) ||
      isSameClubSide(m.awayTeamId, m.awayTeamName, m.leagueId, teamId, teamClubKey, leagueId),
  );
  const homeMatches = teamMatches.filter((m) =>
    isSameClubSide(m.homeTeamId, m.homeTeamName, m.leagueId, teamId, teamClubKey, leagueId),
  );
  const awayMatches = teamMatches.filter((m) =>
    isSameClubSide(m.awayTeamId, m.awayTeamName, m.leagueId, teamId, teamClubKey, leagueId),
  );

  const leagueMatches = completedPrior.filter((m) => m.leagueId === leagueId);
  const pool = leagueMatches.length >= 10 ? leagueMatches : completedPrior;
  let leagueAvgGoals = 1.38;
  if (pool.length > 0) {
    const totalGoals = pool.reduce((acc, m) => acc + (m.homeScore ?? 0) + (m.awayScore ?? 0), 0);
    leagueAvgGoals = clamp(totalGoals / (pool.length * 2), 0.9, 2.2);
  }

  const computeWeightedRates = (subset: FootballMatch[]) => {
    let wSum = 0;
    let gfSum = 0;
    let gaSum = 0;
    const halfLife = Math.max(7, params.timeDecayHalfLifeDays);
    for (const m of subset) {
      const ageDays = Math.max(0, (safeRefMs - Date.parse(m.kickoffIso)) / 86400000);
      const w = Math.exp((-Math.LN2 * ageDays) / halfLife);
      const isHome = isSameClubSide(
        m.homeTeamId,
        m.homeTeamName,
        m.leagueId,
        teamId,
        teamClubKey,
        leagueId,
      );
      gfSum += w * ((isHome ? m.homeScore : m.awayScore) ?? 0);
      gaSum += w * ((isHome ? m.awayScore : m.homeScore) ?? 0);
      wSum += w;
    }
    const priorW = params.shrinkagePriorMatches;
    const smoothedGf = (gfSum + priorW * leagueAvgGoals) / (wSum + priorW);
    const smoothedGa = (gaSum + priorW * leagueAvgGoals) / (wSum + priorW);
    return {
      attack: clamp(smoothedGf / leagueAvgGoals, 0.5, 2.1),
      defense: clamp(smoothedGa / leagueAvgGoals, 0.5, 2.1),
    };
  };

  const overall = computeWeightedRates(teamMatches);
  const homeRates = computeWeightedRates(homeMatches);
  const awayRates = computeWeightedRates(awayMatches);

  let restDays: number | null = null;
  if (teamMatches.length > 0) {
    const lastMs = Date.parse(teamMatches[0].kickoffIso);
    restDays = roundTo(Math.max(0, (safeRefMs - lastMs) / 86400000), 1);
  }

  const dataQuality: 'high' | 'moderate' | 'insufficient' =
    teamMatches.length >= 10 ? 'high' : teamMatches.length >= 3 ? 'moderate' : 'insufficient';

  // Resolve Elo via exact ID or matched historical entry
  let resolvedElo = eloMap.get(teamId);
  if (resolvedElo === undefined && teamMatches.length > 0) {
    const latest = teamMatches[0];
    const matchedId = isSameClubSide(
      latest.homeTeamId,
      latest.homeTeamName,
      latest.leagueId,
      teamId,
      teamClubKey,
      leagueId,
    )
      ? latest.homeTeamId
      : latest.awayTeamId;
    resolvedElo = eloMap.get(matchedId);
  }

  return {
    teamId,
    teamName,
    leagueId,
    eloRating: Math.round(resolvedElo ?? 1500),
    attackStrength: roundTo(overall.attack, 3),
    defenseWeakness: roundTo(overall.defense, 3),
    homeAttackStrength: roundTo(homeRates.attack, 3),
    homeDefenseWeakness: roundTo(homeRates.defense, 3),
    awayAttackStrength: roundTo(awayRates.attack, 3),
    awayDefenseWeakness: roundTo(awayRates.defense, 3),
    restDays,
    last5: summarizeWindow(teamId, teamClubKey, leagueId, teamMatches.slice(0, 5), eloMap),
    last10: summarizeWindow(teamId, teamClubKey, leagueId, teamMatches.slice(0, 10), eloMap),
    last20: summarizeWindow(teamId, teamClubKey, leagueId, teamMatches.slice(0, 20), eloMap),
    homeSplit: summarizeWindow(teamId, teamClubKey, leagueId, homeMatches.slice(0, 10), eloMap),
    awaySplit: summarizeWindow(teamId, teamClubKey, leagueId, awayMatches.slice(0, 10), eloMap),
    dataQuality,
  };
}

export function predictMatch(
  match: FootballMatch,
  historicalMatches: FootballMatch[],
  params: ModelParameters = DEFAULT_CHAMPION_PARAMS,
  eloMapInput?: Map<string, number>,
  trainedMlModel?: TrainedLogisticModel | null,
): MatchPrediction {
  const refMs = Date.parse(match.kickoffIso);
  const safeRefMs = Number.isFinite(refMs) ? refMs : Date.now();
  const priorMatches = historicalMatches.filter(
    (m) =>
      m.status === 'completed' &&
      typeof m.homeScore === 'number' &&
      typeof m.awayScore === 'number' &&
      Date.parse(m.kickoffIso) < safeRefMs,
  );

  const eloMap = eloMapInput ?? computeChronologicalEloMap(priorMatches, params);
  const homeProfile = buildTeamProfile(
    match.homeTeamId,
    match.homeTeamName,
    match.leagueId,
    priorMatches,
    match.kickoffIso,
    params,
    eloMap,
  );
  const awayProfile = buildTeamProfile(
    match.awayTeamId,
    match.awayTeamName,
    match.leagueId,
    priorMatches,
    match.kickoffIso,
    params,
    eloMap,
  );

  const leagueMatches = priorMatches.filter((m) => m.leagueId === match.leagueId);
  const pool = leagueMatches.length >= 10 ? leagueMatches : priorMatches;
  let baseGoalRate = 1.32;
  if (pool.length > 0) {
    const totalGoals = pool.reduce((acc, m) => acc + (m.homeScore ?? 0) + (m.awayScore ?? 0), 0);
    baseGoalRate = clamp(totalGoals / (pool.length * 2), 0.95, 2.0);
  }

  // Combine overall + venue-specific strengths
  const homeAttack = 0.55 * homeProfile.homeAttackStrength + 0.45 * homeProfile.attackStrength;
  const homeDefense = 0.55 * homeProfile.homeDefenseWeakness + 0.45 * homeProfile.defenseWeakness;
  const awayAttack = 0.55 * awayProfile.awayAttackStrength + 0.45 * awayProfile.attackStrength;
  const awayDefense = 0.55 * awayProfile.awayDefenseWeakness + 0.45 * awayProfile.defenseWeakness;

  // Rest-day adjustment (mild fatigue if < 4 days rest)
  const homeRestFactor =
    homeProfile.restDays !== null && homeProfile.restDays < 4 ? 0.96 : 1.0;
  const awayRestFactor =
    awayProfile.restDays !== null && awayProfile.restDays < 4 ? 0.96 : 1.0;

  // H2H historical summary strictly before kickoff
  const homeClubKey = normalizeClubKey(match.homeTeamName);
  const awayClubKey = normalizeClubKey(match.awayTeamName);
  const h2hMatches = priorMatches.filter((m) => {
    const hMatchHome = isSameClubSide(
      m.homeTeamId,
      m.homeTeamName,
      m.leagueId,
      match.homeTeamId,
      homeClubKey,
      match.leagueId,
    );
    const aMatchAway = isSameClubSide(
      m.awayTeamId,
      m.awayTeamName,
      m.leagueId,
      match.awayTeamId,
      awayClubKey,
      match.leagueId,
    );
    const hMatchAway = isSameClubSide(
      m.awayTeamId,
      m.awayTeamName,
      m.leagueId,
      match.homeTeamId,
      homeClubKey,
      match.leagueId,
    );
    const aMatchHome = isSameClubSide(
      m.homeTeamId,
      m.homeTeamName,
      m.leagueId,
      match.awayTeamId,
      awayClubKey,
      match.leagueId,
    );
    return (hMatchHome && aMatchAway) || (hMatchAway && aMatchHome);
  });

  let h2hHomeWins = 0;
  let h2hDraws = 0;
  let h2hAwayWins = 0;
  for (const hm of h2hMatches) {
    const hs = hm.homeScore ?? 0;
    const as = hm.awayScore ?? 0;
    if (hs === as) {
      h2hDraws++;
    } else {
      const homeWasCurrentHome = isSameClubSide(
        hm.homeTeamId,
        hm.homeTeamName,
        hm.leagueId,
        match.homeTeamId,
        homeClubKey,
        match.leagueId,
      );
      if ((homeWasCurrentHome && hs > as) || (!homeWasCurrentHome && as > hs)) {
        h2hHomeWins++;
      } else {
        h2hAwayWins++;
      }
    }
  }

  const lambdaHome = clamp(
    baseGoalRate * params.homeGoalBoost * homeAttack * awayDefense * homeRestFactor,
    0.25,
    4.2,
  );
  const lambdaAway = clamp(
    (baseGoalRate / Math.sqrt(params.homeGoalBoost)) * awayAttack * homeDefense * awayRestFactor,
    0.2,
    4.0,
  );

  // Build 8x8 Dixon-Coles exact score matrix
  const maxGoals = 7;
  const matrix: number[][] = [];
  let totalMass = 0;
  for (let i = 0; i <= maxGoals; i++) {
    const row: number[] = [];
    for (let j = 0; j <= maxGoals; j++) {
      const p =
        poissonPmf(i, lambdaHome) *
        poissonPmf(j, lambdaAway) *
        dixonColesTau(i, j, lambdaHome, lambdaAway, params.rho);
      row.push(p);
      totalMass += p;
    }
    matrix.push(row);
  }

  let poissonHome = 0;
  let poissonDraw = 0;
  let poissonAway = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let btts = 0;
  const scorelines: ScorelineProbability[] = [];

  for (let i = 0; i <= maxGoals; i++) {
    for (let j = 0; j <= maxGoals; j++) {
      const prob = matrix[i][j] / (totalMass || 1);
      scorelines.push({ homeGoals: i, awayGoals: j, probability: prob });
      if (i > j) poissonHome += prob;
      else if (i === j) poissonDraw += prob;
      else poissonAway += prob;

      if (i + j > 1.5) over15 += prob;
      if (i + j > 2.5) over25 += prob;
      if (i + j > 3.5) over35 += prob;
      if (i >= 1 && j >= 1) btts += prob;
    }
  }

  // Elo prior probability (with Davidson-style draw curve)
  const eloDiff = homeProfile.eloRating + params.homeAdvantageElo - awayProfile.eloRating;
  const eloDraw = clamp(0.28 * Math.exp(-(eloDiff * eloDiff) / (2 * 260 * 260)), 0.14, 0.31);
  const eloExpect = 1 / (1 + Math.pow(10, -eloDiff / 400));
  const eloHome = (1 - eloDraw) * eloExpect;
  const eloAway = (1 - eloDraw) * (1 - eloExpect);

  const wElo = clamp(params.eloBlendWeight, 0, 0.6);
  let rawHome = (1 - wElo) * poissonHome + wElo * eloHome;
  let rawDraw = (1 - wElo) * poissonDraw + wElo * eloDraw;
  let rawAway = (1 - wElo) * poissonAway + wElo * eloAway;
  let activeModelVersion = params.version;

  // Optional calibrated Multinomial Logistic Regression ensemble when trained model is provided
  if (trainedMlModel) {
    const feats = buildMatchFeatureVector({
      dcHome: rawHome,
      dcDraw: rawDraw,
      dcAway: rawAway,
      homeElo: homeProfile.eloRating,
      awayElo: awayProfile.eloRating,
      homeAdvElo: params.homeAdvantageElo,
      lambdaHome,
      lambdaAway,
      homeL5Ppg: homeProfile.last5.pointsPerGame,
      awayL5Ppg: awayProfile.last5.pointsPerGame,
      homeRestDays: homeProfile.restDays,
      awayRestDays: awayProfile.restDays,
      homeMatchesCount: homeProfile.last20.matchesCount,
      awayMatchesCount: awayProfile.last20.matchesCount,
    });
    const mlProbs = predictLogisticProbs(trainedMlModel, feats);
    rawHome = 0.5 * rawHome + 0.5 * mlProbs[0];
    rawDraw = 0.5 * rawDraw + 0.5 * mlProbs[1];
    rawAway = 0.5 * rawAway + 0.5 * mlProbs[2];
    activeModelVersion = trainedMlModel.version;
  }

  const { homeWinProb, drawProb, awayWinProb } = normalizeProbabilityTriple(
    rawHome,
    rawDraw,
    rawAway,
  );
  const { mostLikelyOutcome, mostLikelyProb } = deriveMostLikelyOutcome(
    homeWinProb,
    drawProb,
    awayWinProb,
  );

  // First-half (1H) intensity ~ 44% of full-time goals
  const fhLambdaH = lambdaHome * 0.44;
  const fhLambdaA = lambdaAway * 0.44;
  let fhH = 0;
  let fhD = 0;
  let fhA = 0;
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const p = poissonPmf(i, fhLambdaH) * poissonPmf(j, fhLambdaA);
      if (i > j) fhH += p;
      else if (i === j) fhD += p;
      else fhA += p;
    }
  }
  const fhTriple = normalizeProbabilityTriple(fhH, fhD, fhA);

  scorelines.sort((a, b) => b.probability - a.probability);
  const topScorelines = scorelines.slice(0, 6).map((s) => ({
    homeGoals: s.homeGoals,
    awayGoals: s.awayGoals,
    probability: roundTo(s.probability, 4),
  }));

  // Normalized Shannon entropy uncertainty (0 = certain, 1 = uniform 33/33/33)
  const probs = [homeWinProb, drawProb, awayWinProb].map((p) => Math.max(1e-6, p));
  const entropy = -probs.reduce((acc, p) => acc + p * Math.log(p), 0) / Math.log(3);
  const entropyUncertainty = roundTo(clamp(entropy, 0, 1), 3);

  const dataQuality: 'high' | 'moderate' | 'insufficient' =
    homeProfile.dataQuality === 'insufficient' || awayProfile.dataQuality === 'insufficient'
      ? 'insufficient'
      : homeProfile.dataQuality === 'high' && awayProfile.dataQuality === 'high'
        ? 'high'
        : 'moderate';

  const confidenceLevel: MatchPrediction['confidenceLevel'] =
    dataQuality === 'insufficient'
      ? 'insufficient_data'
      : mostLikelyProb >= 0.56 && dataQuality === 'high'
        ? 'high'
        : mostLikelyProb >= 0.43
          ? 'moderate'
          : 'low';

  const outcomeLabelEn =
    mostLikelyOutcome === 'DRAW'
      ? 'Draw'
      : mostLikelyOutcome === 'HOME_WIN'
        ? `${match.homeTeamName} Win`
        : `${match.awayTeamName} Win`;
  const outcomeLabelAr =
    mostLikelyOutcome === 'DRAW'
      ? 'التعادل'
      : mostLikelyOutcome === 'HOME_WIN'
        ? `فوز ${match.homeTeamName}`
        : `فوز ${match.awayTeamName}`;

  const explanationEn =
    dataQuality === 'insufficient'
      ? `Insufficient historical sample for one or both teams (${homeProfile.last20.matchesCount} vs ${awayProfile.last20.matchesCount} prior matches); shrinkage toward league baseline applied. Highest calibrated probability: ${outcomeLabelEn} (${Math.round(mostLikelyProb * 100)}%) — not a guarantee.`
      : `${match.homeTeamName} (Elo ${homeProfile.eloRating}, L5 PPG ${homeProfile.last5.pointsPerGame}) vs ${match.awayTeamName} (Elo ${awayProfile.eloRating}, L5 PPG ${awayProfile.last5.pointsPerGame}). Most likely outcome: ${outcomeLabelEn} (${Math.round(mostLikelyProb * 100)}%). Expected goals ${roundTo(lambdaHome, 2)}–${roundTo(lambdaAway, 2)}; calibrated probabilities are estimates, not guarantees.`;

  const explanationAr =
    dataQuality === 'insufficient'
      ? `البيانات التاريخية غير كافية لأحد الفريقين أو كليهما (${homeProfile.last20.matchesCount} مقابل ${awayProfile.last20.matchesCount} مباراة سابقة)؛ تم تطبيق انكماش بايزي نحو متوسط الدوري. الاحتمال الأعلى: ${outcomeLabelAr} (${Math.round(mostLikelyProb * 100)}%) — تقدير إحصائي وليس ضماناً.`
      : `يستضيف ${match.homeTeamName} (إيلو ${homeProfile.eloRating}، نقاط آخر 5: ${homeProfile.last5.pointsPerGame}) فريق ${match.awayTeamName} (إيلو ${awayProfile.eloRating}، نقاط آخر 5: ${awayProfile.last5.pointsPerGame}). النتيجة الأرجح: ${outcomeLabelAr} (${Math.round(mostLikelyProb * 100)}%). الأهداف المتوقعة ${roundTo(lambdaHome, 2)} مقابل ${roundTo(lambdaAway, 2)} — احتمالات معايرة وليست نتائج مضمونة.`;

  return {
    matchId: match.id,
    leagueId: match.leagueId,
    homeTeamId: match.homeTeamId,
    homeTeamName: match.homeTeamName,
    awayTeamId: match.awayTeamId,
    awayTeamName: match.awayTeamName,
    kickoffIso: match.kickoffIso,
    predictedAt: new Date().toISOString(),
    modelVersion: activeModelVersion,
    fixtureStatus: fromLegacyMatchStatus(match.status, match.authoritativeStatus),
    homeWinProb,
    drawProb,
    awayWinProb,
    mostLikelyOutcome,
    mostLikelyProb,
    expectedHomeGoals: roundTo(lambdaHome, 2),
    expectedAwayGoals: roundTo(lambdaAway, 2),
    topScorelines,
    over15Prob: roundTo(over15, 4),
    over25Prob: roundTo(over25, 4),
    over35Prob: roundTo(over35, 4),
    bttsProb: roundTo(btts, 4),
    firstHalfHomeProb: fhTriple.homeWinProb,
    firstHalfDrawProb: fhTriple.drawProb,
    firstHalfAwayProb: fhTriple.awayWinProb,
    entropyUncertainty,
    confidenceLevel,
    dataQuality,
    homeElo: homeProfile.eloRating,
    awayElo: awayProfile.eloRating,
    h2hSummary: {
      played: h2hMatches.length,
      homeWins: h2hHomeWins,
      draws: h2hDraws,
      awayWins: h2hAwayWins,
    },
    explanationEn,
    explanationAr,
  };
}

/**
 * In-play Bayesian score-state update separating observed live match state from remaining-time Poisson estimate.
 */
export function computeLiveInPlayEstimate(
  match: FootballMatch,
  preMatchPrediction: MatchPrediction,
): { homeWinProb: number; drawProb: number; awayWinProb: number; remainingLambdaH: number; remainingLambdaA: number } | null {
  if (match.status !== 'live' || !match.liveTelemetry) return null;
  const { minute, homeRedCards, awayRedCards } = match.liveTelemetry;
  const gH = match.homeScore ?? 0;
  const gA = match.awayScore ?? 0;
  const remainingFrac = clamp((92 - minute) / 90, 0.02, 1.0);

  // Red card adjustments
  const homeCardMult = Math.pow(0.78, homeRedCards) * Math.pow(1.18, awayRedCards);
  const awayCardMult = Math.pow(0.78, awayRedCards) * Math.pow(1.18, homeRedCards);

  const remLambdaH = clamp(preMatchPrediction.expectedHomeGoals * remainingFrac * homeCardMult, 0.02, 3.5);
  const remLambdaA = clamp(preMatchPrediction.expectedAwayGoals * remainingFrac * awayCardMult, 0.02, 3.5);

  let pH = 0;
  let pD = 0;
  let pA = 0;
  let mass = 0;
  for (let i = 0; i <= 6; i++) {
    for (let j = 0; j <= 6; j++) {
      const p = poissonPmf(i, remLambdaH) * poissonPmf(j, remLambdaA);
      mass += p;
      if (gH + i > gA + j) pH += p;
      else if (gH + i === gA + j) pD += p;
      else pA += p;
    }
  }
  const { homeWinProb, drawProb, awayWinProb } = normalizeProbabilityTriple(pH, pD, pA);

  return {
    homeWinProb,
    drawProb,
    awayWinProb,
    remainingLambdaH: roundTo(remLambdaH, 2),
    remainingLambdaA: roundTo(remLambdaA, 2),
  };
}

/**
 * Compliant Bookmaker / 1xBet Decimal Odds Implied Probability & Value Edge Calculator.
 */
export function analyzeMarketOddsEdge(
  prediction: MatchPrediction,
  homeDecimalOdds: number,
  drawDecimalOdds: number,
  awayDecimalOdds: number,
): OddsComparisonResult {
  const safeH = Math.max(1.01, homeDecimalOdds);
  const safeD = Math.max(1.01, drawDecimalOdds);
  const safeA = Math.max(1.01, awayDecimalOdds);

  const impH = 1 / safeH;
  const impD = 1 / safeD;
  const impA = 1 / safeA;
  const sumImp = impH + impD + impA;

  const fairH = impH / sumImp;
  const fairD = impD / sumImp;
  const fairA = impA / sumImp;

  const edgeH = (prediction.homeWinProb - fairH) * 100;
  const edgeD = (prediction.drawProb - fairD) * 100;
  const edgeA = (prediction.awayWinProb - fairA) * 100;

  const candidates: Array<{ side: OutcomeCode; edge: number; prob: number; odds: number }> = [
    { side: 'H', edge: edgeH, prob: prediction.homeWinProb, odds: safeH },
    { side: 'D', edge: edgeD, prob: prediction.drawProb, odds: safeD },
    { side: 'A', edge: edgeA, prob: prediction.awayWinProb, odds: safeA },
  ];
  candidates.sort((a, b) => b.edge - a.edge);
  const best = candidates[0];

  const b = best.odds - 1;
  const fullKelly = b > 0 ? Math.max(0, (b * best.prob - (1 - best.prob)) / b) : 0;

  return {
    homeDecimalOdds: roundTo(safeH, 2),
    drawDecimalOdds: roundTo(safeD, 2),
    awayDecimalOdds: roundTo(safeA, 2),
    overroundPct: roundTo((sumImp - 1) * 100, 2),
    fairMarketHomeProb: roundTo(fairH, 4),
    fairMarketDrawProb: roundTo(fairD, 4),
    fairMarketAwayProb: roundTo(fairA, 4),
    homeEdgePct: roundTo(edgeH, 2),
    drawEdgePct: roundTo(edgeD, 2),
    awayEdgePct: roundTo(edgeA, 2),
    bestValueSide: best.edge > 1.5 ? best.side : 'NONE',
    bestEdgePct: roundTo(best.edge, 2),
    quarterKellyPct: roundTo(clamp(fullKelly * 0.25 * 100, 0, 10), 2),
  };
}
