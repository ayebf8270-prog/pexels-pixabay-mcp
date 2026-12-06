import type { OutcomeCode } from './types.ts';

export interface LogisticFeatureSample {
  /** Index 0..2 corresponds to H, D, A */
  y: 0 | 1 | 2;
  /** Feature vector (fixed length 9, unscaled) */
  x: number[];
  /** Baseline DC probability [H, D, A] */
  baseProbs: [number, number, number];
}

export interface TrainedLogisticModel {
  version: string;
  trainedOnCount: number;
  validatedOnCount: number;
  featureMeans: number[];
  featureStds: number[];
  /** 3 classes (H=0, D=1, A=2) x (numFeatures + 1 bias) */
  weights: number[][];
  temperature: number;
  validationLogLoss: number;
}

const FEATURE_COUNT = 9;

export function buildMatchFeatureVector(params: {
  dcHome: number;
  dcDraw: number;
  dcAway: number;
  homeElo: number;
  awayElo: number;
  homeAdvElo: number;
  lambdaHome: number;
  lambdaAway: number;
  homeL5Ppg: number;
  awayL5Ppg: number;
  homeRestDays: number | null;
  awayRestDays: number | null;
  homeMatchesCount: number;
  awayMatchesCount: number;
}): number[] {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const hRest = params.homeRestDays ?? 7;
  const aRest = params.awayRestDays ?? 7;
  const hComp = Math.min(1, params.homeMatchesCount / 10);
  const aComp = Math.min(1, params.awayMatchesCount / 10);

  return [
    Math.log(Math.max(1e-3, params.dcHome)),
    Math.log(Math.max(1e-3, params.dcDraw)),
    Math.log(Math.max(1e-3, params.dcAway)),
    clamp((params.homeElo + params.homeAdvElo - params.awayElo) / 400, -2, 2),
    clamp((params.lambdaHome - params.lambdaAway) / 3, -1.5, 1.5),
    clamp((params.lambdaHome + params.lambdaAway - 2.6) / 2, -1.5, 1.5),
    clamp((params.homeL5Ppg - params.awayL5Ppg) / 3, -1, 1),
    clamp((hRest - aRest) / 7, -1, 1),
    (hComp + aComp) * 0.5,
  ];
}

function softmax3(logits: [number, number, number], temperature = 1): [number, number, number] {
  const t = Math.max(0.4, Math.min(3.5, temperature));
  const scaled = [logits[0] / t, logits[1] / t, logits[2] / t];
  const maxL = Math.max(scaled[0], scaled[1], scaled[2]);
  const e0 = Math.exp(scaled[0] - maxL);
  const e1 = Math.exp(scaled[1] - maxL);
  const e2 = Math.exp(scaled[2] - maxL);
  const sum = e0 + e1 + e2 || 1;
  return [e0 / sum, e1 / sum, e2 / sum];
}

export function outcomeToIndex(code: OutcomeCode): 0 | 1 | 2 {
  if (code === 'H') return 0;
  if (code === 'D') return 1;
  return 2;
}

export function predictLogisticProbs(
  model: TrainedLogisticModel,
  rawFeatures: number[],
): [number, number, number] {
  const normX = rawFeatures.map((v, j) => {
    const std = model.featureStds[j] > 1e-6 ? model.featureStds[j] : 1;
    return (v - model.featureMeans[j]) / std;
  });

  const logits: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let z = model.weights[c][0]; // bias
    for (let j = 0; j < FEATURE_COUNT; j++) {
      z += model.weights[c][j + 1] * (normX[j] ?? 0);
    }
    logits[c] = z;
  }

  return softmax3(logits, model.temperature);
}

/**
 * Trains an L2-regularized Multinomial Logistic Regression strictly on trainSamples,
 * then calibrates Temperature Scaling strictly on validationSamples.
 * Never accesses holdout test data.
 */
export function trainCalibratedMultinomialLogistic(
  trainSamples: LogisticFeatureSample[],
  validationSamples: LogisticFeatureSample[],
  version = 'v2.0-ml-logistic-calibrated',
): TrainedLogisticModel | null {
  if (trainSamples.length < 30 || validationSamples.length < 10) {
    return null;
  }

  const n = trainSamples.length;
  const means = new Array<number>(FEATURE_COUNT).fill(0);
  const stds = new Array<number>(FEATURE_COUNT).fill(1);

  for (const s of trainSamples) {
    for (let j = 0; j < FEATURE_COUNT; j++) {
      means[j] += s.x[j] ?? 0;
    }
  }
  for (let j = 0; j < FEATURE_COUNT; j++) {
    means[j] /= n;
  }
  const vars = new Array<number>(FEATURE_COUNT).fill(0);
  for (const s of trainSamples) {
    for (let j = 0; j < FEATURE_COUNT; j++) {
      const d = (s.x[j] ?? 0) - means[j];
      vars[j] += d * d;
    }
  }
  for (let j = 0; j < FEATURE_COUNT; j++) {
    stds[j] = Math.max(0.05, Math.sqrt(vars[j] / n));
  }

  const normalizedTrain = trainSamples.map((s) => ({
    y: s.y,
    nx: s.x.map((v, j) => ((v ?? 0) - means[j]) / stds[j]),
  }));

  // Initialize near Dixon-Coles log-probability identity so optimization starts well-calibrated
  const weights: number[][] = Array.from({ length: 3 }, () =>
    new Array<number>(FEATURE_COUNT + 1).fill(0),
  );
  // Weak prior favoring own log-DC probability feature (index 1..3 in weights[c])
  weights[0][1] = 0.35;
  weights[1][2] = 0.35;
  weights[2][3] = 0.35;

  const l2Lambda = 0.08;
  const lr = 0.12;
  const epochs = 220;

  for (let ep = 0; ep < epochs; ep++) {
    const grad: number[][] = Array.from({ length: 3 }, () =>
      new Array<number>(FEATURE_COUNT + 1).fill(0),
    );
    const stepLr = lr / (1 + ep * 0.012);

    for (const s of normalizedTrain) {
      const logits: [number, number, number] = [weights[0][0], weights[1][0], weights[2][0]];
      for (let c = 0; c < 3; c++) {
        for (let j = 0; j < FEATURE_COUNT; j++) {
          logits[c] += weights[c][j + 1] * s.nx[j];
        }
      }
      const p = softmax3(logits, 1);
      for (let c = 0; c < 3; c++) {
        const target = s.y === c ? 1 : 0;
        const err = p[c] - target;
        grad[c][0] += err;
        for (let j = 0; j < FEATURE_COUNT; j++) {
          grad[c][j + 1] += err * s.nx[j];
        }
      }
    }

    for (let c = 0; c < 3; c++) {
      weights[c][0] -= stepLr * (grad[c][0] / n);
      for (let j = 1; j <= FEATURE_COUNT; j++) {
        const g = grad[c][j] / n + l2Lambda * weights[c][j];
        weights[c][j] -= stepLr * g;
      }
    }

    // Center bias/weights to preserve shift invariance
    for (let j = 0; j <= FEATURE_COUNT; j++) {
      const avg = (weights[0][j] + weights[1][j] + weights[2][j]) / 3;
      weights[0][j] -= avg;
      weights[1][j] -= avg;
      weights[2][j] -= avg;
    }
  }

  // Fit temperature scaling on validation split ONLY
  const tempGrid = [0.75, 0.85, 0.92, 1.0, 1.08, 1.15, 1.25, 1.38, 1.55, 1.75];
  let bestTemp = 1.0;
  let bestValLoss = Number.POSITIVE_INFINITY;

  const valNorm = validationSamples.map((s) => {
    const nx = s.x.map((v, j) => ((v ?? 0) - means[j]) / stds[j]);
    const logits: [number, number, number] = [weights[0][0], weights[1][0], weights[2][0]];
    for (let c = 0; c < 3; c++) {
      for (let j = 0; j < FEATURE_COUNT; j++) {
        logits[c] += weights[c][j + 1] * nx[j];
      }
    }
    return { y: s.y, logits };
  });

  for (const temp of tempGrid) {
    let ll = 0;
    for (const v of valNorm) {
      const probs = softmax3(v.logits, temp);
      ll += -Math.log(Math.max(1e-6, probs[v.y]));
    }
    const meanLl = ll / valNorm.length;
    if (meanLl < bestValLoss) {
      bestValLoss = meanLl;
      bestTemp = temp;
    }
  }

  return {
    version,
    trainedOnCount: n,
    validatedOnCount: validationSamples.length,
    featureMeans: means,
    featureStds: stds,
    weights,
    temperature: bestTemp,
    validationLogLoss: Math.round(bestValLoss * 10000) / 10000,
  };
}
