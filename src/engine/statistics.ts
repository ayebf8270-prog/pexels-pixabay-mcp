import type {
  FootballMatch,
  MatchPrediction,
  ModelParameters,
  OddsComparisonResult,
  OutcomeCode,
  ScorelineProbability,
  TeamAnalysisProfile,
  WindowMetrics,
} from './types.ts';

export const DEFAULT_CHAMPION_PARAMS: ModelParameters = {
  version: 'v1.2-dixon-coles-calibrated',
  rho: -0.11,
  homeAdvantageElo: 65,
  homeGoalBoost: 1.14,
  eloBlendWeight: 0.25,
  timeDecayHalfLifeDays: 60,
  shrinkagePriorMatches: 6,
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

export function computeChronologicalEloMap(
  completedMatches: FootballMatch[],
  params: ModelParameters,
): Map<string, number> {
  const elo = new Map<string, number>();
  const sorted = [...completedMatches]
    .filter((m) => m.status === 'completed' && m.homeScore !== null && m.awayScore !== null)
    .sort((a, b) => new Date(a.kickoffIso).getTime() - new Date(b.kickoffIso).getTime());

  for (const m of sorted) {
    const rH = elo.get(m.homeTeamId) ?? 1500;
    const rA = elo.get(m.awayTeamId) ?? 1500;
    const hs = m.homeScore ?? 0;
    const as = m.awayScore ?? 0;

    const expH = 1 / (1 + Math.pow(10, (rA - (rH + params.homeAdvantageElo)) / 400));
    const actualH = hs > as ? 1 : hs === as ? 0.5 : 0;
    const goalDiff = Math.abs(hs - as);
    const movMultiplier = goalDiff <= 1 ? 1 : Math.log(goalDiff + 1) * (2.2 / ((hs > as ? rH - rA : rA - rH) * 0.001 + 2.2));
    const kFactor = 24 * movMultiplier;

    elo.set(m.homeTeamId, rH + kFactor * (actualH - expH));
    elo.set(m.awayTeamId, rA + kFactor * ((1 - actualH) - (1 - expH)));
  }

  return elo;
}

function summarizeWindow(
  teamId: string,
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
    const isHome = m.homeTeamId === teamId;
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
  const refMs = new Date(referenceIso).getTime();
  const completedPrior = priorMatches
    .filter(
      (m) =>
        m.status === 'completed' &&
        m.homeScore !== null &&
        m.awayScore !== null &&
        new Date(m.kickoffIso).getTime() < refMs,
    )
    .sort((a, b) => new Date(b.kickoffIso).getTime() - new Date(a.kickoffIso).getTime());

  const eloMap = eloMapInput ?? computeChronologicalEloMap(completedPrior, params);
  const teamMatches = completedPrior.filter(
    (m) => m.homeTeamId === teamId || m.awayTeamId === teamId,
  );
  const homeMatches = teamMatches.filter((m) => m.homeTeamId === teamId);
  const awayMatches = teamMatches.filter((m) => m.awayTeamId === teamId);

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
      const ageDays = Math.max(0, (refMs - new Date(m.kickoffIso).getTime()) / 86400000);
      const w = Math.exp((-Math.LN2 * ageDays) / halfLife);
      const isHome = m.homeTeamId === teamId;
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
    const lastMs = new Date(teamMatches[0].kickoffIso).getTime();
    restDays = roundTo(Math.max(0, (refMs - lastMs) / 86400000), 1);
  }

  const dataQuality: 'high' | 'moderate' | 'insufficient' =
    teamMatches.length >= 10 ? 'high' : teamMatches.length >= 3 ? 'moderate' : 'insufficient';

  return {
    teamId,
    teamName,
    leagueId,
    eloRating: Math.round(eloMap.get(teamId) ?? 1500),
    attackStrength: roundTo(overall.attack, 3),
    defenseWeakness: roundTo(overall.defense, 3),
    homeAttackStrength: roundTo(homeRates.attack, 3),
    homeDefenseWeakness: roundTo(homeRates.defense, 3),
    awayAttackStrength: roundTo(awayRates.attack, 3),
    awayDefenseWeakness: roundTo(awayRates.defense, 3),
    restDays,
    last5: summarizeWindow(teamId, teamMatches.slice(0, 5), eloMap),
    last10: summarizeWindow(teamId, teamMatches.slice(0, 10), eloMap),
    last20: summarizeWindow(teamId, teamMatches.slice(0, 20), eloMap),
    homeSplit: summarizeWindow(teamId, homeMatches.slice(0, 10), eloMap),
    awaySplit: summarizeWindow(teamId, awayMatches.slice(0, 10), eloMap),
    dataQuality,
  };
}

export function predictMatch(
  match: FootballMatch,
  historicalMatches: FootballMatch[],
  params: ModelParameters = DEFAULT_CHAMPION_PARAMS,
  eloMapInput?: Map<string, number>,
): MatchPrediction {
  const refMs = new Date(match.kickoffIso).getTime();
  const priorMatches = historicalMatches.filter(
    (m) =>
      m.status === 'completed' &&
      m.homeScore !== null &&
      m.awayScore !== null &&
      new Date(m.kickoffIso).getTime() < refMs,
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

  // H2H adjustment (small Bayesian nudge)
  const h2hMatches = priorMatches.filter(
    (m) =>
      (m.homeTeamId === match.homeTeamId && m.awayTeamId === match.awayTeamId) ||
      (m.homeTeamId === match.awayTeamId && m.awayTeamId === match.homeTeamId),
  );
  let h2hHomeWins = 0;
  let h2hDraws = 0;
  let h2hAwayWins = 0;
  for (const hm of h2hMatches) {
    const hWin = (hm.homeScore ?? 0) > (hm.awayScore ?? 0);
    const aWin = (hm.awayScore ?? 0) > (hm.homeScore ?? 0);
    if ((hm.homeScore ?? 0) === (hm.awayScore ?? 0)) {
      h2hDraws++;
    } else if (
      (hm.homeTeamId === match.homeTeamId && hWin) ||
      (hm.awayTeamId === match.homeTeamId && aWin)
    ) {
      h2hHomeWins++;
    } else {
      h2hAwayWins++;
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
  const rawHome = (1 - wElo) * poissonHome + wElo * eloHome;
  const rawDraw = (1 - wElo) * poissonDraw + wElo * eloDraw;
  const rawAway = (1 - wElo) * poissonAway + wElo * eloAway;
  const norm = rawHome + rawDraw + rawAway;

  const homeWinProb = roundTo(rawHome / norm, 4);
  const drawProb = roundTo(rawDraw / norm, 4);
  const awayWinProb = roundTo(Math.max(0, 1 - homeWinProb - drawProb), 4);

  // First-half (1H) intensity ~ 44% of full-time goals
  const fhLambdaH = lambdaHome * 0.44;
  const fhLambdaA = lambdaAway * 0.44;
  let fhH = 0;
  let fhD = 0;
  let fhA = 0;
  let fhMass = 0;
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const p = poissonPmf(i, fhLambdaH) * poissonPmf(j, fhLambdaA);
      fhMass += p;
      if (i > j) fhH += p;
      else if (i === j) fhD += p;
      else fhA += p;
    }
  }
  const firstHalfHomeProb = roundTo(fhH / fhMass, 4);
  const firstHalfDrawProb = roundTo(fhD / fhMass, 4);
  const firstHalfAwayProb = roundTo(Math.max(0, 1 - firstHalfHomeProb - firstHalfDrawProb), 4);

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

  const maxProb = Math.max(homeWinProb, drawProb, awayWinProb);
  const confidenceLevel: MatchPrediction['confidenceLevel'] =
    dataQuality === 'insufficient'
      ? 'insufficient_data'
      : maxProb >= 0.56 && dataQuality === 'high'
        ? 'high'
        : maxProb >= 0.43
          ? 'moderate'
          : 'low';

  const explanationEn =
    dataQuality === 'insufficient'
      ? `Insufficient historical sample for one or both teams (${homeProfile.last20.matchesCount} vs ${awayProfile.last20.matchesCount} prior matches); heavy Bayesian shrinkage applied toward league baseline.`
      : `${match.homeTeamName} (Elo ${homeProfile.eloRating}, L5 PPG ${homeProfile.last5.pointsPerGame}) hosts ${match.awayTeamName} (Elo ${awayProfile.eloRating}, L5 PPG ${awayProfile.last5.pointsPerGame}). Dixon-Coles intensity estimates ${roundTo(lambdaHome, 2)} vs ${roundTo(lambdaAway, 2)} expected goals with ${Math.round(btts * 100)}% BTTS probability.`;

  const explanationAr =
    dataQuality === 'insufficient'
      ? `البيانات التاريخية غير كافية لأحد الفريقين أو كليهما (${homeProfile.last20.matchesCount} مقابل ${awayProfile.last20.matchesCount} مباراة سابقة)؛ تم تطبيق انكماش بايزي نحو متوسط الدوري مع تحذير انخفاض اليقين.`
      : `يستضيف ${match.homeTeamName} (تصنيف إيلو ${homeProfile.eloRating}، معدل نقاط آخر 5: ${homeProfile.last5.pointsPerGame}) فريق ${match.awayTeamName} (تصنيف إيلو ${awayProfile.eloRating}، معدل نقاط آخر 5: ${awayProfile.last5.pointsPerGame}). يقدّر نموذج ديكسون-كولز الأهداف المتوقعة بـ ${roundTo(lambdaHome, 2)} مقابل ${roundTo(lambdaAway, 2)} مع احتمالية تسجيل الفريقين ${Math.round(btts * 100)}%.`;

  return {
    matchId: match.id,
    leagueId: match.leagueId,
    homeTeamId: match.homeTeamId,
    homeTeamName: match.homeTeamName,
    awayTeamId: match.awayTeamId,
    awayTeamName: match.awayTeamName,
    kickoffIso: match.kickoffIso,
    predictedAt: new Date().toISOString(),
    modelVersion: params.version,
    homeWinProb,
    drawProb,
    awayWinProb,
    expectedHomeGoals: roundTo(lambdaHome, 2),
    expectedAwayGoals: roundTo(lambdaAway, 2),
    topScorelines,
    over15Prob: roundTo(over15, 4),
    over25Prob: roundTo(over25, 4),
    over35Prob: roundTo(over35, 4),
    bttsProb: roundTo(btts, 4),
    firstHalfHomeProb,
    firstHalfDrawProb,
    firstHalfAwayProb,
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
  const homeWinProb = roundTo(pH / (mass || 1), 4);
  const drawProb = roundTo(pD / (mass || 1), 4);
  const awayWinProb = roundTo(Math.max(0, 1 - homeWinProb - drawProb), 4);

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
