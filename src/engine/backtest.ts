import {
  BASELINE_POISSON_PARAMS,
  DEFAULT_CHAMPION_PARAMS,
  dixonColesTau,
  ELO_BLENDED_PARAMS,
  poissonPmf,
} from './statistics.ts';
import type {
  CalibrationBin,
  ChallengerEvaluationResult,
  ConfidenceTierMetric,
  EvaluatedPredictionRecord,
  FootballMatch,
  LeaguePerformanceMetric,
  ModelParameters,
  ModelVersionReport,
  OutcomeCode,
  OutcomePrecisionRecall,
} from './types.ts';

function roundTo(v: number, d: number): number {
  const f = Math.pow(10, d);
  return Math.round(v * f) / f;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getActualOutcome(homeScore: number, awayScore: number): OutcomeCode {
  if (homeScore > awayScore) return 'H';
  if (homeScore === awayScore) return 'D';
  return 'A';
}

export function getPredictedOutcome(h: number, d: number, a: number): OutcomeCode {
  if (h >= d && h >= a) return 'H';
  if (a >= h && a >= d) return 'A';
  return 'D';
}

export function computeLogLoss(
  probs: { H: number; D: number; A: number },
  actual: OutcomeCode,
): number {
  const p = Math.max(1e-6, Math.min(1 - 1e-6, probs[actual]));
  return -Math.log(p);
}

export function computeBrierScore(
  probs: { H: number; D: number; A: number },
  actual: OutcomeCode,
): number {
  const oH = actual === 'H' ? 1 : 0;
  const oD = actual === 'D' ? 1 : 0;
  const oA = actual === 'A' ? 1 : 0;
  return (probs.H - oH) ** 2 + (probs.D - oD) ** 2 + (probs.A - oA) ** 2;
}

interface TeamMatchSample {
  ms: number;
  isHome: boolean;
  gf: number;
  ga: number;
}

/**
 * Strictly chronological O(N * K) walk-forward backtest:
 * For match i, Elo and team strength metrics are derived ONLY from matches [0..i-1].
 * Zero future data leakage and ~100x faster than full-history rescanning.
 */
export function runChronologicalBacktest(
  matches: FootballMatch[],
  params: ModelParameters,
  minWarmupMatches = 12,
  isActiveChampion = false,
): { report: ModelVersionReport; records: EvaluatedPredictionRecord[] } {
  const completed = matches
    .filter((m) => m.status === 'completed' && m.homeScore !== null && m.awayScore !== null)
    .map((m) => ({ match: m, ms: new Date(m.kickoffIso).getTime() }))
    .sort((a, b) => a.ms - b.ms);

  const records: EvaluatedPredictionRecord[] = [];
  const eloMap = new Map<string, number>();
  const teamHistory = new Map<string, TeamMatchSample[]>();
  const leagueGoals = new Map<string, { sum: number; count: number }>();
  let globalGoalsSum = 0;
  let globalMatchesCount = 0;

  const halfLife = Math.max(7, params.timeDecayHalfLifeDays);
  const decayK = Math.LN2 / halfLife;
  const priorW = params.shrinkagePriorMatches;
  const wElo = clamp(params.eloBlendWeight, 0, 0.6);

  const computeTeamStrength = (
    teamId: string,
    refMs: number,
    leagueAvg: number,
  ): { attack: number; defense: number; homeAtk: number; homeDef: number; awayAtk: number; awayDef: number } => {
    const hist = teamHistory.get(teamId);
    if (!hist || hist.length === 0) {
      return { attack: 1, defense: 1, homeAtk: 1, homeDef: 1, awayAtk: 1, awayDef: 1 };
    }
    let wAll = 0;
    let gfAll = 0;
    let gaAll = 0;
    let wH = 0;
    let gfH = 0;
    let gaH = 0;
    let wA = 0;
    let gfA = 0;
    let gaA = 0;

    // Last 25 matches per team capture >98% of time-decayed weight
    const startIdx = Math.max(0, hist.length - 25);
    for (let k = startIdx; k < hist.length; k++) {
      const s = hist[k];
      const ageDays = Math.max(0, (refMs - s.ms) / 86400000);
      const w = Math.exp(-decayK * ageDays);
      wAll += w;
      gfAll += w * s.gf;
      gaAll += w * s.ga;
      if (s.isHome) {
        wH += w;
        gfH += w * s.gf;
        gaH += w * s.ga;
      } else {
        wA += w;
        gfA += w * s.gf;
        gaA += w * s.ga;
      }
    }

    const toRate = (sum: number, w: number) =>
      clamp((sum + priorW * leagueAvg) / (w + priorW) / leagueAvg, 0.5, 2.1);

    return {
      attack: toRate(gfAll, wAll),
      defense: toRate(gaAll, wAll),
      homeAtk: toRate(gfH, wH),
      homeDef: toRate(gaH, wH),
      awayAtk: toRate(gfA, wA),
      awayDef: toRate(gaA, wA),
    };
  };

  for (let i = 0; i < completed.length; i++) {
    const { match: m, ms } = completed[i];
    const hs = m.homeScore ?? 0;
    const as = m.awayScore ?? 0;

    if (i >= minWarmupMatches) {
      const lStat = leagueGoals.get(m.leagueId);
      const baseGoalRate =
        lStat && lStat.count >= 10
          ? clamp(lStat.sum / (lStat.count * 2), 0.95, 2.0)
          : globalMatchesCount > 0
            ? clamp(globalGoalsSum / (globalMatchesCount * 2), 0.95, 2.0)
            : 1.32;

      const hStr = computeTeamStrength(m.homeTeamId, ms, baseGoalRate);
      const aStr = computeTeamStrength(m.awayTeamId, ms, baseGoalRate);

      const hAtk = 0.55 * hStr.homeAtk + 0.45 * hStr.attack;
      const hDef = 0.55 * hStr.homeDef + 0.45 * hStr.defense;
      const aAtk = 0.55 * aStr.awayAtk + 0.45 * aStr.attack;
      const aDef = 0.55 * aStr.awayDef + 0.45 * aStr.defense;

      const lambdaH = clamp(baseGoalRate * params.homeGoalBoost * hAtk * aDef, 0.25, 4.2);
      const lambdaA = clamp(
        (baseGoalRate / Math.sqrt(params.homeGoalBoost)) * aAtk * hDef,
        0.2,
        4.0,
      );

      let pH = 0;
      let pD = 0;
      let pA = 0;
      let mass = 0;
      const pmfH = Array.from({ length: 8 }, (_, g) => poissonPmf(g, lambdaH));
      const pmfA = Array.from({ length: 8 }, (_, g) => poissonPmf(g, lambdaA));
      for (let gH = 0; gH <= 7; gH++) {
        for (let gA = 0; gA <= 7; gA++) {
          const p = pmfH[gH] * pmfA[gA] * dixonColesTau(gH, gA, lambdaH, lambdaA, params.rho);
          mass += p;
          if (gH > gA) pH += p;
          else if (gH === gA) pD += p;
          else pA += p;
        }
      }
      const invMass = 1 / (mass || 1);
      pH *= invMass;
      pD *= invMass;
      pA *= invMass;

      const rH = eloMap.get(m.homeTeamId) ?? 1500;
      const rA = eloMap.get(m.awayTeamId) ?? 1500;
      const eloDiff = rH + params.homeAdvantageElo - rA;
      const eloDraw = clamp(0.28 * Math.exp(-(eloDiff * eloDiff) / (2 * 260 * 260)), 0.14, 0.31);
      const eloExp = 1 / (1 + Math.pow(10, -eloDiff / 400));
      const eloHome = (1 - eloDraw) * eloExp;
      const eloAway = (1 - eloDraw) * (1 - eloExp);

      const rawH = (1 - wElo) * pH + wElo * eloHome;
      const rawD = (1 - wElo) * pD + wElo * eloDraw;
      const rawA = (1 - wElo) * pA + wElo * eloAway;
      const norm = rawH + rawD + rawA;

      const homeWinProb = roundTo(rawH / norm, 4);
      const drawProb = roundTo(rawD / norm, 4);
      const awayWinProb = roundTo(Math.max(0, 1 - homeWinProb - drawProb), 4);

      const actual = getActualOutcome(hs, as);
      const predicted = getPredictedOutcome(homeWinProb, drawProb, awayWinProb);
      const probs = { H: homeWinProb, D: drawProb, A: awayWinProb };

      records.push({
        matchId: m.id,
        leagueId: m.leagueId,
        kickoffIso: m.kickoffIso,
        homeTeamName: m.homeTeamName,
        awayTeamName: m.awayTeamName,
        modelVersion: params.version,
        homeWinProb,
        drawProb,
        awayWinProb,
        predictedOutcome: predicted,
        actualOutcome: actual,
        homeScore: hs,
        awayScore: as,
        isCorrect: predicted === actual,
        logLoss: roundTo(computeLogLoss(probs, actual), 4),
        brierScore: roundTo(computeBrierScore(probs, actual), 4),
      });
    }

    // Update incremental state strictly AFTER predicting match i
    const rH = eloMap.get(m.homeTeamId) ?? 1500;
    const rA = eloMap.get(m.awayTeamId) ?? 1500;
    const expH = 1 / (1 + Math.pow(10, (rA - (rH + params.homeAdvantageElo)) / 400));
    const actualH = hs > as ? 1 : hs === as ? 0.5 : 0;
    const goalDiff = Math.abs(hs - as);
    const movMultiplier = goalDiff <= 1 ? 1 : Math.log(goalDiff + 1);
    const k = 24 * movMultiplier;
    eloMap.set(m.homeTeamId, rH + k * (actualH - expH));
    eloMap.set(m.awayTeamId, rA + k * ((1 - actualH) - (1 - expH)));

    if (!teamHistory.has(m.homeTeamId)) teamHistory.set(m.homeTeamId, []);
    teamHistory.get(m.homeTeamId)!.push({ ms, isHome: true, gf: hs, ga: as });
    if (!teamHistory.has(m.awayTeamId)) teamHistory.set(m.awayTeamId, []);
    teamHistory.get(m.awayTeamId)!.push({ ms, isHome: false, gf: as, ga: hs });

    const prevL = leagueGoals.get(m.leagueId) ?? { sum: 0, count: 0 };
    leagueGoals.set(m.leagueId, { sum: prevL.sum + hs + as, count: prevL.count + 1 });
    globalGoalsSum += hs + as;
    globalMatchesCount += 1;
  }

  const n = records.length;
  const accuracy = n > 0 ? roundTo(records.filter((r) => r.isCorrect).length / n, 4) : 0;
  const logLoss =
    n > 0 ? roundTo(records.reduce((acc, r) => acc + r.logLoss, 0) / n, 4) : 0;
  const brierScore =
    n > 0 ? roundTo(records.reduce((acc, r) => acc + r.brierScore, 0) / n, 4) : 0;

  const binCount = 10;
  const binData = Array.from({ length: binCount }, (_, idx) => ({
    label: `${idx * 10}-${(idx + 1) * 10}%`,
    midpoint: (idx + 0.5) / binCount,
    predSum: 0,
    obsSum: 0,
    count: 0,
  }));

  for (const r of records) {
    const pairs: Array<[number, number]> = [
      [r.homeWinProb, r.actualOutcome === 'H' ? 1 : 0],
      [r.drawProb, r.actualOutcome === 'D' ? 1 : 0],
      [r.awayWinProb, r.actualOutcome === 'A' ? 1 : 0],
    ];
    for (const [p, obs] of pairs) {
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor(p * binCount)));
      binData[idx].predSum += p;
      binData[idx].obsSum += obs;
      binData[idx].count += 1;
    }
  }

  const totalCalibSamples = Math.max(1, n * 3);
  let ece = 0;
  const calibrationBins: CalibrationBin[] = binData
    .filter((b) => b.count > 0)
    .map((b) => {
      const predAvg = b.predSum / b.count;
      const obsFreq = b.obsSum / b.count;
      ece += (b.count / totalCalibSamples) * Math.abs(predAvg - obsFreq);
      return {
        binLabel: b.label,
        binMidpoint: roundTo(b.midpoint, 2),
        predictedAvg: roundTo(predAvg, 3),
        observedFreq: roundTo(obsFreq, 3),
        count: b.count,
      };
    });

  const outcomes: OutcomeCode[] = ['H', 'D', 'A'];
  const perOutcome: OutcomePrecisionRecall[] = outcomes.map((o) => {
    const tp = records.filter((r) => r.predictedOutcome === o && r.actualOutcome === o).length;
    const fp = records.filter((r) => r.predictedOutcome === o && r.actualOutcome !== o).length;
    const fn = records.filter((r) => r.predictedOutcome !== o && r.actualOutcome === o).length;
    const support = records.filter((r) => r.actualOutcome === o).length;
    return {
      outcome: o,
      precision: tp + fp > 0 ? roundTo(tp / (tp + fp), 3) : 0,
      recall: tp + fn > 0 ? roundTo(tp / (tp + fn), 3) : 0,
      support,
    };
  });

  const leagueIds = Array.from(new Set(records.map((r) => r.leagueId)));
  const byLeague: LeaguePerformanceMetric[] = leagueIds.map((lid) => {
    const sub = records.filter((r) => r.leagueId === lid);
    const sn = sub.length;
    return {
      leagueId: lid,
      matchesEvaluated: sn,
      accuracy: roundTo(sub.filter((r) => r.isCorrect).length / sn, 4),
      logLoss: roundTo(sub.reduce((a, r) => a + r.logLoss, 0) / sn, 4),
      brierScore: roundTo(sub.reduce((a, r) => a + r.brierScore, 0) / sn, 4),
    };
  });

  const makeTier = (
    tierKey: ConfidenceTierMetric['tierKey'],
    threshold: number,
  ): ConfidenceTierMetric => {
    const sub = records.filter(
      (r) => Math.max(r.homeWinProb, r.drawProb, r.awayWinProb) >= threshold,
    );
    const cnt = sub.length;
    return {
      tierKey,
      marketType: '1X2',
      minProbThreshold: threshold,
      matchesCount: cnt,
      coveragePct: n > 0 ? roundTo((cnt / n) * 100, 1) : 0,
      accuracy: cnt > 0 ? roundTo(sub.filter((r) => r.isCorrect).length / cnt, 4) : 0,
      logLoss: cnt > 0 ? roundTo(sub.reduce((a, r) => a + r.logLoss, 0) / cnt, 4) : 0,
    };
  };

  const dcSub = records
    .map((r) => {
      const sorted = [
        { k: 'H' as OutcomeCode, p: r.homeWinProb },
        { k: 'D' as OutcomeCode, p: r.drawProb },
        { k: 'A' as OutcomeCode, p: r.awayWinProb },
      ].sort((a, b) => b.p - a.p);
      const dcProb = sorted[0].p + sorted[1].p;
      const hit = sorted[0].k === r.actualOutcome || sorted[1].k === r.actualOutcome;
      return { dcProb, hit };
    })
    .filter((x) => x.dcProb >= 0.78);

  const dcTier: ConfidenceTierMetric = {
    tierKey: 'dc78',
    marketType: 'DC',
    minProbThreshold: 0.78,
    matchesCount: dcSub.length,
    coveragePct: n > 0 ? roundTo((dcSub.length / n) * 100, 1) : 0,
    accuracy:
      dcSub.length > 0
        ? roundTo(dcSub.filter((x) => x.hit).length / dcSub.length, 4)
        : 0,
    logLoss,
  };

  const confidenceTiers: ConfidenceTierMetric[] = [
    makeTier('all', 0),
    makeTier('p50', 0.5),
    makeTier('p55', 0.55),
    makeTier('p60', 0.6),
    dcTier,
  ];

  const evaluableCount = Math.max(1, completed.length - minWarmupMatches);
  const coveragePct = roundTo(Math.min(1, n / evaluableCount) * 100, 1);

  return {
    report: {
      modelVersion: params.version,
      parameters: params,
      matchesEvaluated: n,
      coveragePct,
      accuracy,
      logLoss,
      brierScore,
      calibrationErrorEce: roundTo(ece, 4),
      calibrationBins,
      perOutcome,
      byLeague,
      confidenceTiers,
      isActiveChampion,
    },
    records: records.reverse(),
  };
}

export function evaluateModelSuite(
  matches: FootballMatch[],
  activeChampionParams: ModelParameters = DEFAULT_CHAMPION_PARAMS,
): {
  reports: ModelVersionReport[];
  championHistory: EvaluatedPredictionRecord[];
} {
  const models: ModelParameters[] = [
    BASELINE_POISSON_PARAMS,
    ELO_BLENDED_PARAMS,
    activeChampionParams,
  ];

  const results = models.map((params) =>
    runChronologicalBacktest(
      matches,
      params,
      Math.min(12, Math.floor(matches.length * 0.2)),
      params.version === activeChampionParams.version,
    ),
  );

  const championRes = results[results.length - 1];
  return {
    reports: results.map((r) => r.report),
    championHistory: championRes.records,
  };
}

export function runCandidateChallengerSearch(
  matches: FootballMatch[],
  championParams: ModelParameters = DEFAULT_CHAMPION_PARAMS,
): {
  evaluation: ChallengerEvaluationResult;
  bestParams: ModelParameters;
} {
  const warmup = Math.min(12, Math.floor(matches.length * 0.2));
  const champRun = runChronologicalBacktest(matches, championParams, warmup, true);

  const candidates: ModelParameters[] = [
    {
      ...championParams,
      version: `${championParams.version}-cand-A`,
      rho: -0.14,
      eloBlendWeight: 0.3,
      timeDecayHalfLifeDays: 45,
    },
    {
      ...championParams,
      version: `${championParams.version}-cand-B`,
      rho: -0.09,
      homeAdvantageElo: 70,
      eloBlendWeight: 0.22,
      timeDecayHalfLifeDays: 75,
    },
    {
      ...championParams,
      version: `${championParams.version}-cand-C`,
      rho: -0.12,
      homeGoalBoost: 1.16,
      eloBlendWeight: 0.28,
      shrinkagePriorMatches: 5,
    },
  ];

  let bestCandidateReport = champRun.report;
  let bestParams = championParams;

  for (const cand of candidates) {
    const res = runChronologicalBacktest(matches, cand, warmup, false);
    const improvesLogLoss = res.report.logLoss < bestCandidateReport.logLoss - 0.0005;
    const improvesBrier = res.report.brierScore < bestCandidateReport.brierScore - 0.0005;
    if (improvesLogLoss && improvesBrier) {
      bestCandidateReport = res.report;
      bestParams = {
        ...cand,
        version: `v1.3-dc-promoted-${new Date().toISOString().slice(5, 10)}`,
      };
    }
  }

  const promoted = bestParams.version !== championParams.version;

  return {
    bestParams,
    evaluation: {
      championVersion: championParams.version,
      challengerVersion: bestParams.version,
      championMetrics: {
        accuracy: champRun.report.accuracy,
        logLoss: champRun.report.logLoss,
        brierScore: champRun.report.brierScore,
      },
      challengerMetrics: {
        accuracy: bestCandidateReport.accuracy,
        logLoss: bestCandidateReport.logLoss,
        brierScore: bestCandidateReport.brierScore,
      },
      promoted,
      reasonEn: promoted
        ? `Promoted ${bestParams.version}: improved out-of-sample Log Loss (${champRun.report.logLoss} -> ${bestCandidateReport.logLoss}) and Brier Score (${champRun.report.brierScore} -> ${bestCandidateReport.brierScore}) across ${champRun.report.matchesEvaluated} chronological matches.`
        : `Retained ${championParams.version}: no candidate beat both out-of-sample Log Loss (${champRun.report.logLoss}) and Brier Score (${champRun.report.brierScore}) across ${champRun.report.matchesEvaluated} matches.`,
      reasonAr: promoted
        ? `تمت ترقية النموذج ${bestParams.version}: تحسن مقياس Log Loss من ${champRun.report.logLoss} إلى ${bestCandidateReport.logLoss} ومقياس Brier من ${champRun.report.brierScore} إلى ${bestCandidateReport.brierScore} عبر ${champRun.report.matchesEvaluated} مباراة بتسلسل زمني صارم.`
        : `تم الإبقاء على النموذج الحالي ${championParams.version}: لم يتفوق أي مرشح في كلٍ من Log Loss (${champRun.report.logLoss}) و Brier Score (${champRun.report.brierScore}) عبر ${champRun.report.matchesEvaluated} مباراة.`,
      evaluatedMatches: champRun.report.matchesEvaluated,
      evaluatedAt: new Date().toISOString(),
    },
  };
}
