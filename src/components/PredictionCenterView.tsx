import React, { useEffect, useState } from 'react';
import { BookmarkCheck, BookmarkPlus, Globe, Scale } from 'lucide-react';
import { analyzeMarketOddsEdge } from '../engine/statistics.ts';
import type {
  FootballMatch,
  Language,
  LeagueInfo,
  MatchPrediction,
} from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';
import { fetchJsonSafe } from '../lib/http.ts';

interface ResearchResult {
  query: string;
  summary: string;
  citations: Array<{ title: string; uri: string }>;
  model: string;
  generatedAt: string;
  steps: Array<{ label: string; status: string }>;
}

interface PredictionCenterViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  matches: FootballMatch[];
  predictions: MatchPrediction[];
  selectedMatchId: string | null;
  onSelectMatchId: (id: string) => void;
  savedPredictionIds: Set<string>;
  onSavePrediction: (pred: MatchPrediction) => Promise<void>;
}

export const PredictionCenterView: React.FC<PredictionCenterViewProps> = ({
  t,
  lang,
  leagues,
  matches,
  predictions,
  selectedMatchId,
  onSelectMatchId,
  savedPredictionIds,
  onSavePrediction,
}) => {
  const activePrediction =
    predictions.find((p) => p.matchId === selectedMatchId) ?? predictions[0];
  const activeMatch = matches.find((m) => m.id === activePrediction?.matchId);

  const [homeOdds, setHomeOdds] = useState<string>('2.10');
  const [drawOdds, setDrawOdds] = useState<string>('3.40');
  const [awayOdds, setAwayOdds] = useState<string>('3.50');
  const [saving, setSaving] = useState(false);

  const [researchLoading, setResearchLoading] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [researchReport, setResearchReport] = useState<ResearchResult | null>(null);

  useEffect(() => {
    if (activeMatch?.marketOdds) {
      setHomeOdds(activeMatch.marketOdds.homeOdds.toFixed(2));
      setDrawOdds(activeMatch.marketOdds.drawOdds.toFixed(2));
      setAwayOdds(activeMatch.marketOdds.awayOdds.toFixed(2));
    } else if (activePrediction) {
      // Derive baseline neutral fair decimal odds when bookmaker feed absent
      setHomeOdds((1 / Math.max(0.05, activePrediction.homeWinProb)).toFixed(2));
      setDrawOdds((1 / Math.max(0.05, activePrediction.drawProb)).toFixed(2));
      setAwayOdds((1 / Math.max(0.05, activePrediction.awayWinProb)).toFixed(2));
    }
    setResearchReport(null);
    setResearchError(null);
  }, [activePrediction?.matchId]);

  const getLeagueName = (id: string) => {
    const l = leagues.find((x) => x.id === id);
    return l ? (lang === 'ar' ? l.nameAr : l.nameEn) : id;
  };

  if (!activePrediction) {
    return (
      <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-500">
        {t.emptyMatches}
      </div>
    );
  }

  const parsedH = Math.max(1.01, parseFloat(homeOdds) || 2.0);
  const parsedD = Math.max(1.01, parseFloat(drawOdds) || 3.4);
  const parsedA = Math.max(1.01, parseFloat(awayOdds) || 3.5);
  const edge = analyzeMarketOddsEdge(activePrediction, parsedH, parsedD, parsedA);
  const isSaved = savedPredictionIds.has(activePrediction.matchId);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSavePrediction(activePrediction);
    } finally {
      setSaving(false);
    }
  };

  const handleResearch = async () => {
    setResearchLoading(true);
    setResearchError(null);
    try {
      const data = await fetchJsonSafe<ResearchResult>(
        '/api/ai/research',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            homeTeam: activePrediction.homeTeamName,
            awayTeam: activePrediction.awayTeamName,
            leagueName: getLeagueName(activePrediction.leagueId),
            leagueId: activePrediction.leagueId,
            externalId: activeMatch?.externalId,
            language: lang,
          }),
        },
        lang,
      );
      setResearchReport(data);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Research request failed');
    } finally {
      setResearchLoading(false);
    }
  };

  const qualityLabel =
    activePrediction.dataQuality === 'high'
      ? t.qualityHigh
      : activePrediction.dataQuality === 'moderate'
        ? t.qualityModerate
        : t.qualityInsufficient;

  const confidenceText =
    activePrediction.confidenceLevel === 'high'
      ? t.confHigh
      : activePrediction.confidenceLevel === 'moderate'
        ? t.confModerate
        : activePrediction.confidenceLevel === 'low'
          ? t.confLow
          : t.confInsufficient;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Selector Column */}
      <aside className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden self-start">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t.upcomingMatchesTitle}
          </h2>
        </div>
        <div className="max-h-[640px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
          {predictions.slice(0, 40).map((p) => {
            const active = p.matchId === activePrediction.matchId;
            const likelyText =
              p.mostLikelyOutcome === 'DRAW'
                ? t.drawOutcomeBadge
                : p.mostLikelyOutcome === 'HOME_WIN'
                  ? p.homeTeamName
                  : p.awayTeamName;
            return (
              <button
                key={p.matchId}
                type="button"
                onClick={() => onSelectMatchId(p.matchId)}
                className={`w-full p-3.5 text-start transition-colors ${
                  active
                    ? 'bg-emerald-500/10 dark:bg-emerald-500/15'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular flex items-center justify-between gap-2">
                  <span>
                    {getLeagueName(p.leagueId)} · {formatMatchDateTime(p.kickoffIso, lang)}
                  </span>
                  <span>{p.fixtureStatus ?? 'SCHEDULED'}</span>
                </div>
                <div className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                  {p.homeTeamName} vs {p.awayTeamName}
                </div>
                <div className="mt-1 text-xs font-mono-tabular text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                  <span dir="ltr">
                    {(p.homeWinProb * 100).toFixed(0)}% / {(p.drawProb * 100).toFixed(0)}% /{' '}
                    {(p.awayWinProb * 100).toFixed(0)}%
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-sans font-medium truncate">
                    {likelyText}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Prediction Detail Column */}
      <div className="lg:col-span-8 space-y-6">
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                <span>{getLeagueName(activePrediction.leagueId)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {formatMatchDateTime(activePrediction.kickoffIso, lang)}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {activePrediction.fixtureStatus ?? 'SCHEDULED'}
                </span>
                <span aria-hidden="true">·</span>
                <span dir="ltr" className="font-mono-tabular">
                  {t.modelVersion}: {activePrediction.modelVersion}
                </span>
              </div>
              <h2 className="mt-1.5 text-xl font-semibold text-slate-900 dark:text-slate-100">
                {activePrediction.homeTeamName} vs {activePrediction.awayTeamName}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || isSaved}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  isSaved
                    ? 'bg-slate-200 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
              >
                {isSaved ? (
                  <BookmarkCheck className="w-4 h-4" />
                ) : (
                  <BookmarkPlus className="w-4 h-4" />
                )}
                <span>{isSaved ? t.savedToTracker : t.savePrediction}</span>
              </button>

              <button
                type="button"
                onClick={handleResearch}
                disabled={researchLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-500/60 transition-colors whitespace-nowrap shrink-0"
              >
                <Globe className="w-4 h-4 text-emerald-500" />
                <span>{researchLoading ? t.researchRunning : t.runMatchResearch}</span>
              </button>
            </div>
          </div>

          {/* 1X2 Probabilities */}
          <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{t.homeWin}</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                {(activePrediction.homeWinProb * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                xG {activePrediction.expectedHomeGoals.toFixed(2)} · Elo {activePrediction.homeElo}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{t.draw}</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-slate-800 dark:text-slate-200">
                {(activePrediction.drawProb * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                {t.confidenceLabel}: {confidenceText}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{t.awayWin}</div>
              <div className="mt-1 text-2xl font-semibold font-mono-tabular text-sky-600 dark:text-sky-400">
                {(activePrediction.awayWinProb * 100).toFixed(1)}%
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                xG {activePrediction.expectedAwayGoals.toFixed(2)} · Elo {activePrediction.awayElo}
              </div>
            </div>
          </div>

          {/* Most Likely Outcome Callout */}
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400">{t.mostLikelyLabel}: </span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {activePrediction.mostLikelyOutcome === 'DRAW'
                  ? t.drawOutcomeBadge
                  : activePrediction.mostLikelyOutcome === 'HOME_WIN'
                    ? activePrediction.homeTeamName
                    : activePrediction.awayTeamName}
              </span>{' '}
              <span className="font-mono-tabular text-slate-700 dark:text-slate-200">
                ({(activePrediction.mostLikelyProb * 100).toFixed(1)}%)
              </span>
            </div>
            <div className="text-slate-500 dark:text-slate-400 font-mono-tabular">
              {t.dataQuality}: {qualityLabel} · {t.confidenceLabel}: {confidenceText}
            </div>
          </div>

          {/* Secondary Markets + First Half + Scorelines */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {t.topScorelines}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {activePrediction.topScorelines.map((s) => (
                  <div
                    key={`${s.homeGoals}-${s.awayGoals}`}
                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-center"
                  >
                    <div
                      dir="ltr"
                      className="text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100"
                    >
                      {s.homeGoals} – {s.awayGoals}
                    </div>
                    <div className="text-xs font-mono-tabular text-emerald-600 dark:text-emerald-400">
                      {(s.probability * 100).toFixed(1)}%
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 text-xs">
              <div className="font-semibold text-slate-700 dark:text-slate-200">
                {t.overUnder} & {t.firstHalf}
              </div>
              <div className="space-y-2 font-mono-tabular">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">Over 1.5 / 2.5 / 3.5</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0" dir="ltr">
                    {(activePrediction.over15Prob * 100).toFixed(1)}% ·{' '}
                    {(activePrediction.over25Prob * 100).toFixed(1)}% ·{' '}
                    {(activePrediction.over35Prob * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">{t.btts}</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
                    {(activePrediction.bttsProb * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">{t.firstHalf} (1/X/2)</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0" dir="ltr">
                    {(activePrediction.firstHalfHomeProb * 100).toFixed(0)}% /{' '}
                    {(activePrediction.firstHalfDrawProb * 100).toFixed(0)}% /{' '}
                    {(activePrediction.firstHalfAwayProb * 100).toFixed(0)}%
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">{t.doubleChanceTitle}</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0" dir="ltr">
                    {((activePrediction.homeWinProb + activePrediction.drawProb) * 100).toFixed(1)}% /{' '}
                    {((activePrediction.awayWinProb + activePrediction.drawProb) * 100).toFixed(1)}% /{' '}
                    {((activePrediction.homeWinProb + activePrediction.awayWinProb) * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">{t.drawNoBetTitle}</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0" dir="ltr">
                    {(
                      (activePrediction.homeWinProb /
                        Math.max(0.01, activePrediction.homeWinProb + activePrediction.awayWinProb)) *
                      100
                    ).toFixed(1)}
                    % /{' '}
                    {(
                      (activePrediction.awayWinProb /
                        Math.max(0.01, activePrediction.homeWinProb + activePrediction.awayWinProb)) *
                      100
                    ).toFixed(1)}
                    %
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 dark:text-slate-400">{t.h2hTitle}</span>
                  <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0" dir="ltr">
                    {activePrediction.h2hSummary.played}M ({activePrediction.h2hSummary.homeWins}W-
                    {activePrediction.h2hSummary.draws}D-{activePrediction.h2hSummary.awayWins}L)
                  </span>
                </div>
                {Math.max(
                  activePrediction.homeWinProb,
                  activePrediction.drawProb,
                  activePrediction.awayWinProb,
                ) >= 0.55 &&
                  activePrediction.dataQuality === 'high' && (
                    <div className="pt-1 text-emerald-600 dark:text-emerald-400 font-semibold font-sans">
                      {t.selectiveQualifiedBadge}
                    </div>
                  )}
              </div>
            </div>
          </div>

          {/* Statistical Rationale & Data Quality */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {t.statisticalExplanation}
              </span>
              <span className="text-slate-500 dark:text-slate-400 font-mono-tabular">
                {t.dataQuality}: {qualityLabel} · {t.uncertaintyLabel}:{' '}
                {activePrediction.entropyUncertainty.toFixed(3)}
              </span>
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {lang === 'ar' ? activePrediction.explanationAr : activePrediction.explanationEn}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t.disclaimerNote}</p>
          </div>
        </section>

        {/* Compliant Bookmaker / 1xBet Odds Edge Analyzer */}
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-emerald-500" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.oddsAnalyzerTitle}
              </h3>
            </div>
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {t.overroundLabel}: {edge.overroundPct.toFixed(2)}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">{t.oddsHomeLabel}</span>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={homeOdds}
                onChange={(e) => setHomeOdds(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">{t.oddsDrawLabel}</span>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={drawOdds}
                onChange={(e) => setDrawOdds(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500 dark:text-slate-400">{t.oddsAwayLabel}</span>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={awayOdds}
                onChange={(e) => setAwayOdds(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono-tabular rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs font-mono-tabular">
            <div>
              <div className="text-slate-500 dark:text-slate-400">{t.fairImpliedLabel}</div>
              <div className="mt-1 text-slate-900 dark:text-slate-100">
                {(edge.fairMarketHomeProb * 100).toFixed(1)}% /{' '}
                {(edge.fairMarketDrawProb * 100).toFixed(1)}% /{' '}
                {(edge.fairMarketAwayProb * 100).toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">{t.modelEdgeLabel}</div>
              <div className="mt-1 text-slate-900 dark:text-slate-100">
                H {edge.homeEdgePct >= 0 ? '+' : ''}
                {edge.homeEdgePct}% · D {edge.drawEdgePct >= 0 ? '+' : ''}
                {edge.drawEdgePct}% · A {edge.awayEdgePct >= 0 ? '+' : ''}
                {edge.awayEdgePct}%
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">{t.quarterKellyLabel}</div>
              <div className="mt-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                {edge.bestValueSide !== 'NONE'
                  ? `${edge.bestValueSide} (+${edge.bestEdgePct}% · ${edge.quarterKellyPct}%)`
                  : 'No Positive Edge'}
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">{t.complianceOddsNote}</p>
        </section>

        {/* Web-Grounded Match Intelligence Research Output */}
        {(researchError || researchReport) && (
          <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.runMatchResearch}
            </h3>
            {researchError ? (
              <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-400">
                {t.errorPrefix}: {researchError}
              </div>
            ) : (
              researchReport && (
                <div className="space-y-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                    {researchReport.steps.map((st, idx) => (
                      <div key={idx}>
                        {idx + 1}. {st.label}
                      </div>
                    ))}
                  </div>
                  <div className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                    {researchReport.summary}
                  </div>
                  {researchReport.citations.length > 0 && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {t.researchSources}
                      </div>
                      <ul className="space-y-1 text-xs">
                        {researchReport.citations.map((c, idx) => (
                          <li key={idx}>
                            <a
                              href={c.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-emerald-600 dark:text-emerald-400 hover:underline break-all"
                            >
                              {c.title}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )
            )}
          </section>
        )}
      </div>
    </div>
  );
};
