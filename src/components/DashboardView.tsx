import React from 'react';
import { ArrowUpRight, Radio, Sparkles, TrendingUp } from 'lucide-react';
import type {
  FootballMatch,
  Language,
  LeagueInfo,
  MatchPrediction,
  ModelVersionReport,
  TeamStandingRow,
} from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';

interface DashboardViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  selectedLeagueId: string;
  onSelectLeague: (id: string) => void;
  matches: FootballMatch[];
  predictions: MatchPrediction[];
  standings: TeamStandingRow[];
  championReport: ModelVersionReport | undefined;
  onOpenPrediction: (matchId: string) => void;
  onOpenMatches: () => void;
  onOpenAnalytics: () => void;
  onOpenTeamSearch: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  t,
  lang,
  leagues,
  selectedLeagueId,
  onSelectLeague,
  matches,
  predictions,
  standings,
  championReport,
  onOpenPrediction,
  onOpenMatches,
  onOpenAnalytics,
  onOpenTeamSearch,
}) => {
  const leagueMatches =
    selectedLeagueId === 'all'
      ? matches
      : matches.filter((m) => m.leagueId === selectedLeagueId);

  const liveMatches = leagueMatches.filter((m) => m.status === 'live');
  const filteredPredictions =
    selectedLeagueId === 'all'
      ? predictions
      : predictions.filter((p) => p.leagueId === selectedLeagueId);

  const featuredPred =
    filteredPredictions.find((p) => p.dataQuality === 'high') ?? filteredPredictions[0];

  const leagueStandings = standings
    .filter((s) =>
      selectedLeagueId === 'all' ? s.leagueId === 'eng.1' : s.leagueId === selectedLeagueId,
    )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 6);

  const getLeagueName = (id: string) => {
    const l = leagues.find((x) => x.id === id);
    return l ? (lang === 'ar' ? l.nameAr : l.nameEn) : id;
  };

  const renderMostLikelyLabel = (p: MatchPrediction) => {
    if (p.mostLikelyOutcome === 'DRAW') return t.drawOutcomeBadge;
    return p.mostLikelyOutcome === 'HOME_WIN' ? p.homeTeamName : p.awayTeamName;
  };

  return (
    <div className="space-y-8">
      {/* League Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onSelectLeague('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedLeagueId === 'all'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            {t.allLeagues}
          </button>
          {leagues.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => onSelectLeague(l.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                selectedLeagueId === l.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {lang === 'ar' ? l.nameAr : l.nameEn}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenTeamSearch}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60 transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
          <span>{t.semanticSearchTitle}</span>
        </button>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.kpiLogLoss}</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {championReport ? championReport.logLoss.toFixed(4) : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {championReport?.modelVersion ?? '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.kpiBrierScore}</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {championReport ? championReport.brierScore.toFixed(4) : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ECE {championReport ? championReport.calibrationErrorEce.toFixed(4) : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.kpiAccuracy}</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
            {championReport ? `${(championReport.accuracy * 100).toFixed(1)}%` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {championReport ? `${championReport.matchesEvaluated} ${t.completedMatchesTitle}` : '—'}
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.kpiMatchesTracked}</div>
          <div className="mt-1.5 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {leagueMatches.length.toLocaleString('en-US')}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {liveMatches.length} {t.statusLive} · {filteredPredictions.length} {t.statusScheduled}
          </div>
        </div>
      </div>

      {/* Main Two-Column Grid: Featured Prediction + Live Monitor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Featured Upcoming Matchup */}
        <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.featuredMatchTitle}
              </h2>
              {featuredPred && (
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>
                    {getLeagueName(featuredPred.leagueId)} ·{' '}
                    <span className="font-mono-tabular">
                      {formatMatchDateTime(featuredPred.kickoffIso, lang)}
                    </span>
                  </span>
                  <span dir="ltr" className="font-mono-tabular">
                    {featuredPred.modelVersion}
                  </span>
                </div>
              )}
            </div>
            {featuredPred && (
              <button
                type="button"
                onClick={() => onOpenPrediction(featuredPred.matchId)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
              >
                <span>{t.navPredictions}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {featuredPred ? (
            <div className="space-y-6">
              <div className="grid grid-cols-3 items-center gap-4 py-3 border-y border-slate-200 dark:border-slate-800">
                <div>
                  <div className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {featuredPred.homeTeamName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
                    Elo {featuredPred.homeElo} · xG {featuredPred.expectedHomeGoals.toFixed(2)}
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t.expectedGoals}
                  </div>
                  <div className="mt-1 text-xl font-semibold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                    {featuredPred.expectedHomeGoals.toFixed(2)} – {featuredPred.expectedAwayGoals.toFixed(2)}
                  </div>
                </div>
                <div className={lang === 'ar' ? 'text-left' : 'text-right'}>
                  <div className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {featuredPred.awayTeamName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
                    Elo {featuredPred.awayElo} · xG {featuredPred.expectedAwayGoals.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* 1X2 Probability Bar */}
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-mono-tabular text-slate-700 dark:text-slate-300">
                  <span>
                    {t.homeWin}: {(featuredPred.homeWinProb * 100).toFixed(1)}%
                  </span>
                  <span>
                    {t.draw}: {(featuredPred.drawProb * 100).toFixed(1)}%
                  </span>
                  <span>
                    {t.awayWin}: {(featuredPred.awayWinProb * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${featuredPred.homeWinProb * 100}%` }}
                  />
                  <div
                    className="bg-slate-400 dark:bg-slate-500 h-full"
                    style={{ width: `${featuredPred.drawProb * 100}%` }}
                  />
                  <div
                    className="bg-sky-500 h-full"
                    style={{ width: `${featuredPred.awayWinProb * 100}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
                  <span className="text-slate-600 dark:text-slate-300">
                    {t.mostLikelyLabel}:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {renderMostLikelyLabel(featuredPred)} ({(featuredPred.mostLikelyProb * 100).toFixed(1)}%)
                    </strong>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    {featuredPred.fixtureStatus ?? 'SCHEDULED'} ·{' '}
                    {featuredPred.dataQuality === 'high'
                      ? t.qualityHigh
                      : featuredPred.dataQuality === 'moderate'
                        ? t.qualityModerate
                        : t.qualityInsufficient}
                  </span>
                </div>
              </div>

              {/* Secondary Markets & Top Scorelines */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">O/U 2.5</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                    {(featuredPred.over25Prob * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{t.btts}</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                    {(featuredPred.bttsProb * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{t.topScorelines}</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                    {featuredPred.topScorelines[0] ? (
                      <span dir="ltr" className="inline-block">
                        {featuredPred.topScorelines[0].homeGoals}-{featuredPred.topScorelines[0].awayGoals} (
                        {(featuredPred.topScorelines[0].probability * 100).toFixed(1)}%)
                      </span>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{t.uncertaintyLabel}</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                    {featuredPred.entropyUncertainty.toFixed(3)}
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {lang === 'ar' ? featuredPred.explanationAr : featuredPred.explanationEn}
              </p>
            </div>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8">{t.emptyMatches}</p>
          )}
        </section>

        {/* Live Match Monitor Summary */}
        <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-rose-500" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.liveMatchesTitle}
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenMatches}
              className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              {t.navMatches}
            </button>
          </div>

          {liveMatches.length > 0 ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {liveMatches.slice(0, 5).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={onOpenMatches}
                  className="w-full py-3 flex items-center justify-between gap-3 text-start hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 rounded-lg transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {m.homeTeamName} vs {m.awayTeamName}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                      <span>{getLeagueName(m.leagueId)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-rose-500 font-mono-tabular">
                        {m.liveTelemetry?.period ?? t.statusLive}
                      </span>
                    </div>
                  </div>
                  <div
                    dir="ltr"
                    className="text-base font-semibold font-mono-tabular text-slate-900 dark:text-slate-100 shrink-0"
                  >
                    {m.homeScore ?? 0} – {m.awayScore ?? 0}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-6 text-sm text-slate-500 dark:text-slate-400">
              {t.noLiveMatches}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t.disclaimerNote}</span>
            <button
              type="button"
              onClick={onOpenAnalytics}
              className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium hover:underline whitespace-nowrap shrink-0 ms-2"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>{t.navAnalytics}</span>
            </button>
          </div>
        </section>
      </div>

      {/* Upcoming Predictions Table + Top Standings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            {t.upcomingMatchesTitle}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-start font-medium">{t.matchCol}</th>
                  <th className="py-2 text-end font-medium">1</th>
                  <th className="py-2 text-end font-medium">X</th>
                  <th className="py-2 text-end font-medium">2</th>
                  <th className="py-2 text-end font-medium">{t.predictedCol}</th>
                  <th className="py-2 text-end font-medium">xG</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredPredictions.slice(0, 7).map((p) => (
                  <tr
                    key={p.matchId}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 pe-3">
                      <button
                        type="button"
                        onClick={() => onOpenPrediction(p.matchId)}
                        className="text-start font-medium text-slate-900 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400"
                      >
                        {p.homeTeamName} vs {p.awayTeamName}
                      </button>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                        {getLeagueName(p.leagueId)} · {formatMatchDateTime(p.kickoffIso, lang)} ·{' '}
                        {p.fixtureStatus ?? 'SCHEDULED'}
                      </div>
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-slate-800 dark:text-slate-200">
                      {(p.homeWinProb * 100).toFixed(0)}%
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-slate-500 dark:text-slate-400">
                      {(p.drawProb * 100).toFixed(0)}%
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-slate-800 dark:text-slate-200">
                      {(p.awayWinProb * 100).toFixed(0)}%
                    </td>
                    <td className="py-2.5 text-end text-xs font-medium text-slate-800 dark:text-slate-200">
                      {renderMostLikelyLabel(p)}
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-emerald-600 dark:text-emerald-400">
                      <span dir="ltr" className="inline-block">
                        {p.expectedHomeGoals.toFixed(1)}–{p.expectedAwayGoals.toFixed(1)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-4">
            {t.standingsTitle} ·{' '}
            {getLeagueName(selectedLeagueId === 'all' ? 'eng.1' : selectedLeagueId)}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-start font-medium">{t.rankCol}</th>
                  <th className="py-2 text-start font-medium">{t.teamCol}</th>
                  <th className="py-2 text-end font-medium">{t.playedCol}</th>
                  <th className="py-2 text-end font-medium">{t.gdCol}</th>
                  <th className="py-2 text-end font-medium">{t.ptsCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {leagueStandings.map((row) => (
                  <tr key={row.teamId}>
                    <td className="py-2.5 font-mono-tabular text-slate-500 dark:text-slate-400">
                      {row.rank}
                    </td>
                    <td className="py-2.5 font-medium text-slate-900 dark:text-slate-100">
                      {row.teamName}
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-slate-600 dark:text-slate-300">
                      {row.played}
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular text-slate-600 dark:text-slate-300">
                      {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                    </td>
                    <td className="py-2.5 text-end font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
