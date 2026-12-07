export type Language = 'en' | 'ar';

export type CanonicalFixtureStatus =
  | 'SCHEDULED'
  | 'TIMED'
  | 'LIVE'
  | 'FINISHED'
  | 'POSTPONED'
  | 'CANCELLED'
  | 'ABANDONED'
  | 'UNKNOWN';

export type MatchStatus =
  | 'scheduled'
  | 'timed'
  | 'live'
  | 'completed'
  | 'postponed'
  | 'cancelled'
  | 'abandoned'
  | 'unknown';

export type ValidationStatus = 'verified' | 'partial' | 'insufficient';

export type OutcomeCode = 'H' | 'D' | 'A';

export type MostLikelyOutcome = 'HOME_WIN' | 'DRAW' | 'AWAY_WIN';

export interface DataProvenance {
  sourceId: string;
  sourceName: string;
  collectedAt: string;
  updatedAt: string;
  validationStatus: ValidationStatus;
}

export interface LeagueInfo {
  id: string;
  espnSlug: string;
  nameEn: string;
  nameAr: string;
  countryEn: string;
  countryAr: string;
  tier: number;
}

export interface TeamStandingRow {
  teamId: string;
  teamName: string;
  shortName: string;
  leagueId: string;
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  logoUrl?: string;
  provenance: DataProvenance;
}

export interface MatchEventItem {
  id: string;
  minute: number;
  type: 'goal' | 'yellow_card' | 'red_card' | 'substitution' | 'other';
  teamSide: 'home' | 'away';
  playerName: string;
  detail?: string;
}

export interface LiveTelemetry {
  minute: number;
  period: string;
  homePossession?: number;
  awayPossession?: number;
  homeShots?: number;
  awayShots?: number;
  homeShotsOnTarget?: number;
  awayShotsOnTarget?: number;
  homeCorners?: number;
  awayCorners?: number;
  homeYellowCards: number;
  awayYellowCards: number;
  homeRedCards: number;
  awayRedCards: number;
  events: MatchEventItem[];
  sourceVerified: boolean;
}

export interface MarketOddsSnapshot {
  provider: string;
  homeOdds: number;
  drawOdds: number;
  awayOdds: number;
  over25Odds?: number;
  under25Odds?: number;
  capturedAt: string;
}

export interface FootballMatch {
  id: string;
  externalId: string;
  leagueId: string;
  season: string;
  kickoffIso: string;
  status: MatchStatus;
  authoritativeStatus?: CanonicalFixtureStatus;
  rawProviderStatus?: string;
  statusReason?: string;
  homeTeamId: string;
  homeTeamName: string;
  homeLogoUrl?: string;
  awayTeamId: string;
  awayTeamName: string;
  awayLogoUrl?: string;
  homeScore: number | null;
  awayScore: number | null;
  homeHalfScore?: number | null;
  awayHalfScore?: number | null;
  venue?: string;
  liveTelemetry?: LiveTelemetry;
  marketOdds?: MarketOddsSnapshot;
  provenance: DataProvenance;
}

export interface WindowMetrics {
  matchesCount: number;
  wins: number;
  draws: number;
  losses: number;
  goalsScoredAvg: number;
  goalsConcededAvg: number;
  pointsPerGame: number;
  avgOpponentElo: number;
  formString: string;
}

export interface TeamAnalysisProfile {
  teamId: string;
  teamName: string;
  leagueId: string;
  eloRating: number;
  attackStrength: number;
  defenseWeakness: number;
  homeAttackStrength: number;
  homeDefenseWeakness: number;
  awayAttackStrength: number;
  awayDefenseWeakness: number;
  restDays: number | null;
  last5: WindowMetrics;
  last10: WindowMetrics;
  last20: WindowMetrics;
  homeSplit: WindowMetrics;
  awaySplit: WindowMetrics;
  dataQuality: 'high' | 'moderate' | 'insufficient';
}

export interface ScorelineProbability {
  homeGoals: number;
  awayGoals: number;
  probability: number;
}

export interface ModelParameters {
  version: string;
  rho: number;
  homeAdvantageElo: number;
  homeGoalBoost: number;
  eloBlendWeight: number;
  timeDecayHalfLifeDays: number;
  shrinkagePriorMatches: number;
  temperature?: number;
  eloKFactor?: number;
  eloLambdaGamma?: number;
  opponentAdjustAlpha?: number;
  venueSplitWeight?: number;
  offseasonEloRetention?: number;
}

export interface MatchPrediction {
  matchId: string;
  leagueId: string;
  homeTeamId: string;
  homeTeamName: string;
  awayTeamId: string;
  awayTeamName: string;
  kickoffIso: string;
  predictedAt: string;
  modelVersion: string;
  fixtureStatus?: CanonicalFixtureStatus;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  mostLikelyOutcome: MostLikelyOutcome;
  mostLikelyProb: number;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  topScorelines: ScorelineProbability[];
  over15Prob: number;
  over25Prob: number;
  over35Prob: number;
  bttsProb: number;
  firstHalfHomeProb: number;
  firstHalfDrawProb: number;
  firstHalfAwayProb: number;
  entropyUncertainty: number;
  confidenceLevel: 'high' | 'moderate' | 'low' | 'insufficient_data';
  dataQuality: 'high' | 'moderate' | 'insufficient';
  homeElo: number;
  awayElo: number;
  h2hSummary: {
    played: number;
    homeWins: number;
    draws: number;
    awayWins: number;
  };
  explanationEn: string;
  explanationAr: string;
}

export interface OddsComparisonResult {
  homeDecimalOdds: number;
  drawDecimalOdds: number;
  awayDecimalOdds: number;
  overroundPct: number;
  fairMarketHomeProb: number;
  fairMarketDrawProb: number;
  fairMarketAwayProb: number;
  homeEdgePct: number;
  drawEdgePct: number;
  awayEdgePct: number;
  bestValueSide: OutcomeCode | 'NONE';
  bestEdgePct: number;
  quarterKellyPct: number;
}

export interface EvaluatedPredictionRecord {
  matchId: string;
  leagueId: string;
  kickoffIso: string;
  homeTeamId?: string;
  awayTeamId?: string;
  homeTeamName: string;
  awayTeamName: string;
  modelVersion: string;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  predictedOutcome: OutcomeCode;
  actualOutcome: OutcomeCode;
  homeScore: number;
  awayScore: number;
  isCorrect: boolean;
  logLoss: number;
  brierScore: number;
}

export interface CalibrationBin {
  binLabel: string;
  binMidpoint: number;
  predictedAvg: number;
  observedFreq: number;
  count: number;
}

export interface OutcomePrecisionRecall {
  outcome: OutcomeCode;
  precision: number;
  recall: number;
  f1Score: number;
  support: number;
}

export interface ConfusionMatrix3x3 {
  labels: ['H', 'D', 'A'];
  /** rows = actual H/D/A, cols = predicted H/D/A */
  counts: [[number, number, number], [number, number, number], [number, number, number]];
}

export interface LeaguePerformanceMetric {
  leagueId: string;
  matchesEvaluated: number;
  accuracy: number;
  logLoss: number;
  brierScore: number;
}

export interface TeamPerformanceMetric {
  teamId: string;
  teamName: string;
  leagueId: string;
  matchesEvaluated: number;
  accuracy: number;
  logLoss: number;
  brierScore: number;
}

export interface PeriodPerformanceMetric {
  periodKey: string;
  matchesEvaluated: number;
  accuracy: number;
  logLoss: number;
  brierScore: number;
}

export interface ConfidenceRangeMetric {
  rangeLabel: string;
  minProb: number;
  maxProb: number;
  matchesCount: number;
  expectedAccuracy: number;
  observedAccuracy: number;
  calibrationGap: number;
  logLoss: number;
}

export interface ConfidenceTierMetric {
  tierKey: 'all' | 'p50' | 'p55' | 'p60' | 'dc78';
  marketType: '1X2' | 'DC';
  minProbThreshold: number;
  matchesCount: number;
  coveragePct: number;
  accuracy: number;
  logLoss: number;
}

export interface DiagnosticInsight {
  severity: 'warning' | 'info';
  category: 'overconfidence' | 'weak_outcome' | 'weak_league' | 'insufficient_data' | 'feature_error';
  messageEn: string;
  messageAr: string;
}

export interface ModelVersionReport {
  modelVersion: string;
  splitLabel?: 'holdout_test' | 'walk_forward';
  parameters: ModelParameters;
  matchesEvaluated: number;
  coveragePct: number;
  accuracy: number;
  logLoss: number;
  brierScore: number;
  macroF1: number;
  calibrationErrorEce: number;
  confusionMatrix: ConfusionMatrix3x3;
  calibrationBins: CalibrationBin[];
  perOutcome: OutcomePrecisionRecall[];
  byLeague: LeaguePerformanceMetric[];
  byTeam?: TeamPerformanceMetric[];
  byPeriod?: PeriodPerformanceMetric[];
  byConfidenceRange?: ConfidenceRangeMetric[];
  confidenceTiers?: ConfidenceTierMetric[];
  diagnostics?: DiagnosticInsight[];
  isActiveChampion: boolean;
}

export interface SplitMetadata {
  totalCompleted: number;
  trainCount: number;
  validationCount: number;
  testCount: number;
  trainEndIso: string;
  validationEndIso: string;
  testStartIso: string;
  testEndIso: string;
}

export interface ChallengerEvaluationResult {
  championVersion: string;
  challengerVersion: string;
  championMetrics: { accuracy: number; logLoss: number; brierScore: number };
  challengerMetrics: { accuracy: number; logLoss: number; brierScore: number };
  promoted: boolean;
  reasonEn: string;
  reasonAr: string;
  evaluatedMatches: number;
  evaluatedAt: string;
}

export interface TrackedPredictionRecord {
  fixtureId: string;
  leagueId: string;
  homeTeamId: string;
  homeTeam: string;
  awayTeamId: string;
  awayTeam: string;
  kickoffTimestamp: string;
  predictionTimestamp: string;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  mostLikelyOutcome: MostLikelyOutcome;
  expectedHomeGoals: number;
  expectedAwayGoals: number;
  bttsProb: number;
  over25Prob: number;
  dataQuality: 'high' | 'moderate' | 'insufficient';
  confidenceLevel: 'high' | 'moderate' | 'low' | 'insufficient_data';
  modelVersion: string;
  status: 'PENDING' | 'SETTLED' | 'VOID';
  actualHomeScore: number | null;
  actualAwayScore: number | null;
  actualOutcome: OutcomeCode | null;
  isCorrect: boolean | null;
  logLoss: number | null;
  brierScore: number | null;
  settledAt: string | null;
}

export interface TrackerSummaryReport {
  totalTracked: number;
  pendingCount: number;
  settledCount: number;
  voidCount: number;
  accuracy: number;
  logLoss: number;
  brierScore: number;
  macroF1: number;
  confusionMatrix: ConfusionMatrix3x3;
  records: TrackedPredictionRecord[];
}

