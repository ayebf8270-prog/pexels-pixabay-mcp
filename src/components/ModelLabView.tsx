import React, { useState } from 'react';
import { AlertTriangle, FlaskConical, Info } from 'lucide-react';
import type {
  ChallengerEvaluationResult,
  EvaluatedPredictionRecord,
  Language,
  LeagueInfo,
  ModelVersionReport,
  SplitMetadata,
  TrackerSummaryReport,
} from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';

interface ModelLabViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  modelReports: ModelVersionReport[];
  splitMetadata?: SplitMetadata;
  trackerReport?: TrackerSummaryReport;
  evaluationHistory: EvaluatedPredictionRecord[];
  lastChallengerEvaluation: ChallengerEvaluationResult | null;
  onRunChallengerEvaluation: () => Promise<void>;
}

export const ModelLabView: React.FC<ModelLabViewProps> = ({
  t,
  lang,
  leagues,
  modelReports,
  splitMetadata,
  trackerReport,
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

      {/* Strict Chronological Train / Validation / Holdout Test Split Banner */}
      {splitMetadata && (
        <section className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            {t.splitBannerTitle}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono-tabular">
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-slate-500 dark:text-slate-400">Train Split (50%)</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {splitMetadata.trainCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {'<= '}
                {splitMetadata.trainEndIso.slice(0, 10)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <div className="text-slate-500 dark:text-slate-400">Validation Split (20%)</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {splitMetadata.validationCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {'<= '}
                {splitMetadata.validationEndIso.slice(0, 10)}
              </div>
            </div>
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30">
              <div className="text-emerald-600 dark:text-emerald-400">Holdout Test Split (30%)</div>
              <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                {splitMetadata.testCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {splitMetadata.testStartIso.slice(0, 10)} – {splitMetadata.testEndIso.slice(0, 10)}
              </div>
            </div>
          </div>
        </section>
      )}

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

      {/* Model Version Comparison Table (Baselines vs Statistical vs Trained ML) */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        {(() => {
          const bestLogLoss = modelReports.length > 0 ? Math.min(...modelReports.map((r) => r.logLoss)) : 0;
          return (
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-2 text-start font-medium whitespace-nowrap">{t.modelVersion}</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">{t.coverageCol}</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">{t.accuracyCol}</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">{t.macroF1Label}</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">Log Loss</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">Brier Score</th>
                  <th className="py-2 px-2 text-end font-medium whitespace-nowrap">ECE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {modelReports.map((rep) => {
                  const isBestLoss = Math.abs(rep.logLoss - bestLogLoss) < 1e-4;
                  const lossColorClass = isBestLoss
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : rep.logLoss > 1.25
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-900 dark:text-slate-100';
                  return (
                    <tr
                      key={rep.modelVersion}
                      className={rep.isActiveChampion ? 'bg-emerald-500/5' : ''}
                    >
                      <td className="py-3 px-2 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <span dir="ltr" className="font-mono-tabular">{rep.modelVersion}</span>
                        {rep.isActiveChampion && (
                          <span className="text-xs text-emerald-600 dark:text-emerald-400 ms-1.5">
                            (Active)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2 text-end font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {rep.coveragePct.toFixed(1)}% ({rep.matchesEvaluated})
                      </td>
                      <td className="py-3 px-2 text-end font-mono-tabular text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {(rep.accuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-3 px-2 text-end font-mono-tabular text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {rep.macroF1.toFixed(3)}
                      </td>
                      <td className={`py-3 px-2 text-end font-mono-tabular whitespace-nowrap ${lossColorClass}`}>
                        {rep.logLoss.toFixed(4)}
                      </td>
                      <td className="py-3 px-2 text-end font-mono-tabular text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {rep.brierScore.toFixed(4)}
                      </td>
                      <td className="py-3 px-2 text-end font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {rep.calibrationErrorEce.toFixed(4)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          );
        })()}
      </section>

      {/* Diagnostics & Honest Limitations Panel (Phase 5) */}
      {championReport?.diagnostics && championReport.diagnostics.length > 0 && (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.diagnosticsTitle}
          </h3>
          <div className="space-y-2">
            {championReport.diagnostics.map((d, idx) => (
              <div
                key={idx}
                className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                  d.severity === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {d.severity === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{lang === 'ar' ? d.messageAr : d.messageEn}</span>
              </div>
            ))}
          </div>
        </section>
      )}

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

      {/* Calibration Curve + Confusion Matrix + Outcome Precision/Recall/F1 + League Perf */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              {t.calibrationTitle}
            </h3>
            <div className="w-full flex justify-center" dir="ltr">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full max-w-[360px] h-auto text-slate-400"
                role="img"
                aria-label={t.calibrationTitle}
              >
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
                <line
                  x1={pad}
                  y1={pad + innerH}
                  x2={pad + innerW}
                  y2={pad}
                  stroke="currentColor"
                  strokeOpacity="0.4"
                  strokeDasharray="4 4"
                />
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
          </div>

          {championReport?.confusionMatrix && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t.confusionMatrixTitle}
              </h4>
              <table className="w-full text-xs font-mono-tabular" dir="ltr">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-1.5 text-left">Actual \ Pred</th>
                    <th className="py-1.5 text-right">H</th>
                    <th className="py-1.5 text-right">D</th>
                    <th className="py-1.5 text-right">A</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {championReport.confusionMatrix.labels.map((lbl, rowIdx) => (
                    <tr key={lbl}>
                      <td className="py-1.5 font-semibold text-slate-700 dark:text-slate-300">{lbl}</td>
                      {championReport.confusionMatrix.counts[rowIdx].map((cnt, colIdx) => (
                        <td
                          key={colIdx}
                          className={`py-1.5 text-right ${
                            rowIdx === colIdx
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {cnt}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
                  <div className="text-emerald-600 dark:text-emerald-400">
                    F1: {o.f1Score.toFixed(3)} · n={o.support}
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

      {/* Phase 5: Confidence Ranges + Time Period + Club Performance */}
      {championReport && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.confRangePerfTitle}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono-tabular">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 text-start">Range</th>
                    <th className="py-1.5 text-end">N</th>
                    <th className="py-1.5 text-end">Pred Avg</th>
                    <th className="py-1.5 text-end">Obs Acc</th>
                    <th className="py-1.5 text-end">Gap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(championReport.byConfidenceRange ?? []).map((cr) => (
                    <tr key={cr.rangeLabel}>
                      <td className="py-2 text-slate-800 dark:text-slate-200">{cr.rangeLabel}</td>
                      <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                        {cr.matchesCount}
                      </td>
                      <td className="py-2 text-end text-slate-800 dark:text-slate-200">
                        {(cr.expectedAccuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 text-end text-emerald-600 dark:text-emerald-400">
                        {(cr.observedAccuracy * 100).toFixed(1)}%
                      </td>
                      <td
                        className={`py-2 text-end ${
                          cr.calibrationGap > 0.05
                            ? 'text-amber-500 font-semibold'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {cr.calibrationGap >= 0 ? '+' : ''}
                        {(cr.calibrationGap * 100).toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lg:col-span-6 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.periodPerfTitle}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs font-mono-tabular">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-1.5 text-start">Period</th>
                    <th className="py-1.5 text-end">N</th>
                    <th className="py-1.5 text-end">{t.accuracyCol}</th>
                    <th className="py-1.5 text-end">Log Loss</th>
                    <th className="py-1.5 text-end">Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {(championReport.byPeriod ?? []).map((pr) => (
                    <tr key={pr.periodKey}>
                      <td className="py-2 text-slate-800 dark:text-slate-200">{pr.periodKey}</td>
                      <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                        {pr.matchesEvaluated}
                      </td>
                      <td className="py-2 text-end text-emerald-600 dark:text-emerald-400">
                        {(pr.accuracy * 100).toFixed(1)}%
                      </td>
                      <td className="py-2 text-end text-slate-800 dark:text-slate-200">
                        {pr.logLoss.toFixed(4)}
                      </td>
                      <td className="py-2 text-end text-slate-600 dark:text-slate-300">
                        {pr.brierScore.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Phase 5: Team Performance Summary (Best & Weakest clubs) */}
      {championReport?.byTeam && championReport.byTeam.length > 0 && (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {t.teamPerfTitle}
          </h3>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 text-start">{t.teamCol}</th>
                  <th className="py-1.5 text-start">{t.allLeagues}</th>
                  <th className="py-1.5 text-end">N</th>
                  <th className="py-1.5 text-end">{t.accuracyCol}</th>
                  <th className="py-1.5 text-end">Log Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
                {championReport.byTeam.slice(0, 24).map((tp) => (
                  <tr key={tp.teamId}>
                    <td className="py-1.5 font-sans font-medium text-slate-900 dark:text-slate-100">
                      {tp.teamName}
                    </td>
                    <td className="py-1.5 font-sans text-slate-500 dark:text-slate-400">
                      {getLeagueName(tp.leagueId)}
                    </td>
                    <td className="py-1.5 text-end text-slate-600 dark:text-slate-300">
                      {tp.matchesEvaluated}
                    </td>
                    <td className="py-1.5 text-end text-slate-900 dark:text-slate-100">
                      {(tp.accuracy * 100).toFixed(1)}%
                    </td>
                    <td className="py-1.5 text-end text-emerald-600 dark:text-emerald-400">
                      {tp.logLoss.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Phase 4: Immutable Pre-Kickoff Prediction Accuracy Tracker */}
      {trackerReport && (
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.trackerTitle}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.trackerSubtitle}
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono-tabular">
              <span className="text-slate-600 dark:text-slate-300">
                {t.trackerPending}: {trackerReport.pendingCount}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {t.trackerSettled}: {trackerReport.settledCount}
                {trackerReport.settledCount > 0 && ` (${(trackerReport.accuracy * 100).toFixed(1)}%)`}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {t.trackerVoid}: {trackerReport.voidCount}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-1.5 text-start">{t.matchCol}</th>
                  <th className="py-1.5 text-start">{t.predTimestampCol}</th>
                  <th className="py-1.5 text-end">1 / X / 2</th>
                  <th className="py-1.5 text-end">{t.predictedCol}</th>
                  <th className="py-1.5 text-end">{t.scoreCol}</th>
                  <th className="py-1.5 text-end">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
                {trackerReport.records.slice(0, 40).map((rec) => (
                  <tr key={rec.fixtureId}>
                    <td className="py-2 font-sans">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {rec.homeTeam} vs {rec.awayTeam}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
                        {formatMatchDateTime(rec.kickoffTimestamp, lang)} · {rec.modelVersion}
                      </div>
                    </td>
                    <td className="py-2 text-slate-600 dark:text-slate-300">
                      {formatMatchDateTime(rec.predictionTimestamp, lang)}
                    </td>
                    <td className="py-2 text-end text-slate-700 dark:text-slate-300" dir="ltr">
                      {(rec.homeWinProb * 100).toFixed(0)}/{(rec.drawProb * 100).toFixed(0)}/
                      {(rec.awayWinProb * 100).toFixed(0)}
                    </td>
                    <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                      {rec.mostLikelyOutcome}
                    </td>
                    <td className="py-2 text-end text-slate-900 dark:text-slate-100">
                      {rec.actualHomeScore !== null && rec.actualAwayScore !== null
                        ? `${rec.actualHomeScore} – ${rec.actualAwayScore}`
                        : '—'}
                    </td>
                    <td
                      className={`py-2 text-end font-semibold ${
                        rec.status === 'SETTLED'
                          ? rec.isCorrect
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-500'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {rec.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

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
