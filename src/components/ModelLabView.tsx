import React, { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import type {
  ChallengerEvaluationResult,
  EvaluatedPredictionRecord,
  Language,
  LeagueInfo,
  ModelVersionReport,
} from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';

interface ModelLabViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  modelReports: ModelVersionReport[];
  evaluationHistory: EvaluatedPredictionRecord[];
  lastChallengerEvaluation: ChallengerEvaluationResult | null;
  onRunChallengerEvaluation: () => Promise<void>;
}

export const ModelLabView: React.FC<ModelLabViewProps> = ({
  t,
  lang,
  leagues,
  modelReports,
  evaluationHistory,
  lastChallengerEvaluation,
  onRunChallengerEvaluation,
}) => {
  const [runningEval, setRunningEval] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'correct' | 'miss'>('all');

  const championReport =
    modelReports.find((r) => r.isActiveChampion) ?? modelReports[modelReports.length - 1];

  const getLeagueName = (id: string) => {
    const l = leagues.find((x) => x.id === id);
    return l ? (lang === 'ar' ? l.nameAr : l.nameEn) : id;
  };

  const handleRunChallenger = async () => {
    setRunningEval(true);
    try {
      await onRunChallengerEvaluation();
    } finally {
      setRunningEval(false);
    }
  };

  const filteredHistory = evaluationHistory.filter((r) => {
    if (historyFilter === 'correct') return r.isCorrect;
    if (historyFilter === 'miss') return !r.isCorrect;
    return true;
  });

  // Calibration SVG coordinates
  const bins = championReport?.calibrationBins ?? [];
  const chartW = 360;
  const chartH = 220;
  const pad = 28;
  const innerW = chartW - pad * 2;
  const innerH = chartH - pad * 2;

  const pointsAttr = bins
    .map((b) => {
      const x = pad + b.predictedAvg * innerW;
      const y = pad + (1 - b.observedFreq) * innerH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-6">
      {/* Header + Challenger Evaluation Action */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.modelComparisonTitle}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t.calibrationSubtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunChallenger}
          disabled={runningEval}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
        >
          <FlaskConical className="w-4 h-4" />
          <span>{runningEval ? t.evaluatingModels : t.runChallengerEval}</span>
        </button>
      </div>

      {lastChallengerEvaluation && (
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/40 space-y-1.5">
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            {lastChallengerEvaluation.promoted ? 'Champion Promoted' : 'Champion Retained'} ·{' '}
            <span className="font-mono-tabular">
              {lastChallengerEvaluation.challengerVersion}
            </span>
          </div>
          <p className="text-sm text-slate-800 dark:text-slate-200">
            {lang === 'ar' ? lastChallengerEvaluation.reasonAr : lastChallengerEvaluation.reasonEn}
          </p>
        </div>
      )}

      {/* Model Version Comparison Table */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-2 text-start font-medium">{t.modelVersion}</th>
              <th className="py-2 text-end font-medium">{t.coverageCol}</th>
              <th className="py-2 text-end font-medium">{t.accuracyCol}</th>
              <th className="py-2 text-end font-medium">Log Loss</th>
              <th className="py-2 text-end font-medium">Brier Score</th>
              <th className="py-2 text-end font-medium">ECE</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {modelReports.map((rep) => (
              <tr
                key={rep.modelVersion}
                className={rep.isActiveChampion ? 'bg-emerald-500/5' : ''}
              >
                <td className="py-3 font-medium text-slate-900 dark:text-slate-100">
                  {rep.modelVersion}{' '}
                  {rep.isActiveChampion && (
                    <span className="text-xs text-emerald-600 dark:text-emerald-400 ms-1">
                      (Active)
                    </span>
                  )}
                </td>
                <td className="py-3 text-end font-mono-tabular text-slate-600 dark:text-slate-300">
                  {rep.coveragePct.toFixed(1)}% ({rep.matchesEvaluated})
                </td>
                <td className="py-3 text-end font-mono-tabular text-slate-900 dark:text-slate-100">
                  {(rep.accuracy * 100).toFixed(1)}%
                </td>
                <td className="py-3 text-end font-mono-tabular text-emerald-600 dark:text-emerald-400 font-semibold">
                  {rep.logLoss.toFixed(4)}
                </td>
                <td className="py-3 text-end font-mono-tabular text-slate-900 dark:text-slate-100">
                  {rep.brierScore.toFixed(4)}
                </td>
                <td className="py-3 text-end font-mono-tabular text-slate-600 dark:text-slate-300">
                  {rep.calibrationErrorEce.toFixed(4)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Selective Confidence Tiers (Accuracy vs Coverage) */}
      {championReport?.confidenceTiers && championReport.confidenceTiers.length > 0 && (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.confidenceTiersTitle}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t.confidenceTiersSubtitle}
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {championReport.confidenceTiers.map((tier) => {
              const tierLabel =
                tier.tierKey === 'all'
                  ? '1X2 All (100%)'
                  : tier.tierKey === 'p50'
                    ? '1X2 >= 50%'
                    : tier.tierKey === 'p55'
                      ? '1X2 >= 55%'
                      : tier.tierKey === 'p60'
                        ? '1X2 >= 60%'
                        : 'Double Chance >= 78%';
              return (
                <div
                  key={tier.tierKey}
                  className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1"
                >
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400" dir="ltr">
                    {tierLabel}
                  </div>
                  <div className="text-2xl font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                    {(tier.accuracy * 100).toFixed(1)}%
                  </div>
                  <div className="text-xs font-mono-tabular text-slate-600 dark:text-slate-300">
                    {tier.matchesCount} {t.completedMatchesTitle} ({tier.coveragePct.toFixed(1)}%)
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Calibration Curve + League & Outcome Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.calibrationTitle}
          </h3>
          <div className="w-full flex justify-center" dir="ltr">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full max-w-[360px] h-auto text-slate-400"
              role="img"
              aria-label={t.calibrationTitle}
            >
              {/* Grid lines */}
              {[0.25, 0.5, 0.75, 1].map((g) => (
                <line
                  key={g}
                  x1={pad}
                  y1={pad + (1 - g) * innerH}
                  x2={pad + innerW}
                  y2={pad + (1 - g) * innerH}
                  stroke="currentColor"
                  strokeOpacity="0.15"
                  strokeDasharray="3 3"
                />
              ))}
              {/* Ideal diagonal */}
              <line
                x1={pad}
                y1={pad + innerH}
                x2={pad + innerW}
                y2={pad}
                stroke="currentColor"
                strokeOpacity="0.4"
                strokeDasharray="4 4"
              />
              {/* Observed reliability curve */}
              {bins.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#10b981"
                  strokeWidth="2.5"
                  points={pointsAttr}
                />
              )}
              {bins.map((b) => {
                const x = pad + b.predictedAvg * innerW;
                const y = pad + (1 - b.observedFreq) * innerH;
                return (
                  <circle
                    key={b.binLabel}
                    cx={x}
                    cy={y}
                    r="4"
                    fill="#10b981"
                  />
                );
              })}
              <text x={pad} y={chartH - 6} fontSize="10" fill="currentColor">
                0%
              </text>
              <text x={pad + innerW - 22} y={chartH - 6} fontSize="10" fill="currentColor">
                100%
              </text>
              <text x="4" y={pad + 4} fontSize="10" fill="currentColor">
                1.0
              </text>
              <text x="4" y={pad + innerH} fontSize="10" fill="currentColor">
                0.0
              </text>
            </svg>
          </div>
        </section>

        <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              {t.outcomeMetricsTitle}
            </h3>
            <div className="grid grid-cols-3 gap-4 text-xs font-mono-tabular">
              {(championReport?.perOutcome ?? []).map((o) => (
                <div
                  key={o.outcome}
                  className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                >
                  <div className="text-slate-500 dark:text-slate-400">
                    {o.outcome === 'H' ? t.homeWin : o.outcome === 'D' ? t.draw : t.awayWin}
                  </div>
                  <div className="mt-1 text-slate-900 dark:text-slate-100">
                    {t.precisionCol}: {(o.precision * 100).toFixed(1)}%
                  </div>
                  <div className="text-slate-900 dark:text-slate-100">
                    {t.recallCol}: {(o.recall * 100).toFixed(1)}%
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    n = {o.support}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              {t.leaguePerfTitle}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 text-start font-medium">{t.allLeagues}</th>
                    <th className="py-1.5 text-end font-medium">N</th>
                    <th className="py-1.5 text-end font-medium">{t.accuracyCol}</th>
                    <th className="py-1.5 text-end font-medium">Log Loss</th>
                    <th className="py-1.5 text-end font-medium">Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
                  {(championReport?.byLeague ?? []).map((lp) => (
                    <tr key={lp.leagueId}>
                      <td className="py-2 font-sans text-slate-800 dark:text-slate-200">
                        {getLeagueName(lp.leagueId)}
                      </td>
                      <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                        {lp.matchesEvaluated}
                      </td>
                      <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                        {(lp.accuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 text-end text-emerald-600 dark:text-emerald-400">
                        {lp.logLoss.toFixed(4)}
                      </td>
                      <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                        {lp.brierScore.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      </div>

      {/* Unfiltered Historical Evaluation Log (never hides misses) */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.predictionHistoryTitle}
          </h3>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['all', 'correct', 'miss'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setHistoryFilter(f)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  historyFilter === f
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {f === 'all' ? t.filterAll : f === 'correct' ? t.filterCorrect : t.filterMisses}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 text-start font-medium">{t.matchCol}</th>
                <th className="py-2 text-end font-medium">{t.scoreCol}</th>
                <th className="py-2 text-end font-medium">1 / X / 2</th>
                <th className="py-2 text-end font-medium">{t.predictedCol}</th>
                <th className="py-2 text-end font-medium">{t.actualCol}</th>
                <th className="py-2 text-end font-medium">Log Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
              {filteredHistory.slice(0, 60).map((r) => (
                <tr key={r.matchId}>
                  <td className="py-2 font-sans">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {r.homeTeamName} vs {r.awayTeamName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                      {getLeagueName(r.leagueId)} · {formatMatchDateTime(r.kickoffIso, lang)}
                    </div>
                  </td>
                  <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                    {r.homeScore} – {r.awayScore}
                  </td>
                  <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                    {(r.homeWinProb * 100).toFixed(0)}/{(r.drawProb * 100).toFixed(0)}/
                    {(r.awayWinProb * 100).toFixed(0)}
                  </td>
                  <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                    {r.predictedOutcome}
                  </td>
                  <td
                    className={`py-2 text-end font-semibold ${
                      r.isCorrect ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                    }`}
                  >
                    {r.actualOutcome}
                  </td>
                  <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                    {r.logLoss.toFixed(3)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
