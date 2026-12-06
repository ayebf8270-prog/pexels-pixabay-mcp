import React, { useState } from 'react';
import { Activity, Clock, Radio, Search, X } from 'lucide-react';
import type {
  FootballMatch,
  Language,
  LeagueInfo,
  LiveTelemetry,
  MatchStatus,
} from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';
import { fetchJsonSafe } from '../lib/http.ts';

interface LiveEstimate {
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
  remainingLambdaH: number;
  remainingLambdaA: number;
}

interface MatchesViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  matches: FootballMatch[];
  onOpenPrediction: (matchId: string) => void;
}

export const MatchesView: React.FC<MatchesViewProps> = ({
  t,
  lang,
  leagues,
  matches,
  onOpenPrediction,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'upcoming' | 'completed' | 'exceptions'>('all');
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [selectedMatch, setSelectedMatch] = useState<FootballMatch | null>(null);
  const [telemetry, setTelemetry] = useState<LiveTelemetry | null>(null);
  const [liveEstimate, setLiveEstimate] = useState<LiveEstimate | null>(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  const getLeagueName = (id: string) => {
    const l = leagues.find((x) => x.id === id);
    return l ? (lang === 'ar' ? l.nameAr : l.nameEn) : id;
  };

  const isUpcomingStatus = (s: MatchStatus) => s === 'scheduled' || s === 'timed';
  const isExceptionStatus = (s: MatchStatus) =>
    s === 'postponed' || s === 'cancelled' || s === 'abandoned' || s === 'unknown';

  const filtered = matches
    .filter((m) => {
      if (statusFilter === 'all') return true;
      if (statusFilter === 'live') return m.status === 'live';
      if (statusFilter === 'upcoming') return isUpcomingStatus(m.status);
      if (statusFilter === 'completed') return m.status === 'completed';
      return isExceptionStatus(m.status);
    })
    .filter((m) => (leagueFilter === 'all' ? true : m.leagueId === leagueFilter))
    .filter((m) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        m.homeTeamName.toLowerCase().includes(q) ||
        m.awayTeamName.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (a.status === 'live' && b.status !== 'live') return -1;
      if (b.status === 'live' && a.status !== 'live') return 1;
      if (isUpcomingStatus(a.status) && isUpcomingStatus(b.status)) {
        return new Date(a.kickoffIso).getTime() - new Date(b.kickoffIso).getTime();
      }
      return new Date(b.kickoffIso).getTime() - new Date(a.kickoffIso).getTime();
    })
    .slice(0, 80);

  const handleInspectTelemetry = async (match: FootballMatch) => {
    setSelectedMatch(match);
    setTelemetry(match.liveTelemetry ?? null);
    setLiveEstimate(null);
    setTelemetryError(null);
    setLoadingTelemetry(true);
    try {
      const data = await fetchJsonSafe<{
        liveTelemetry?: LiveTelemetry | null;
        liveEstimate?: LiveEstimate | null;
      }>(
        `/api/football/match/${encodeURIComponent(match.leagueId)}/${encodeURIComponent(match.externalId)}/summary`,
        undefined,
        lang,
      );
      setTelemetry(data.liveTelemetry ?? null);
      setLiveEstimate(data.liveEstimate ?? null);
    } catch (err) {
      setTelemetryError(err instanceof Error ? err.message : 'Telemetry fetch error');
    } finally {
      setLoadingTelemetry(false);
    }
  };

  const statusLabel = (s: MatchStatus, auth?: FootballMatch['authoritativeStatus']) => {
    const code = auth ?? (s === 'completed' ? 'FINISHED' : s.toUpperCase());
    switch (code) {
      case 'LIVE':
        return t.statusLive;
      case 'SCHEDULED':
        return t.statusScheduled;
      case 'TIMED':
        return t.statusTimed;
      case 'FINISHED':
        return t.statusCompleted;
      case 'POSTPONED':
        return t.statusPostponed;
      case 'CANCELLED':
        return t.statusCancelled;
      case 'ABANDONED':
        return t.statusAbandoned;
      default:
        return t.statusUnknown;
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {(['all', 'live', 'upcoming', 'completed', 'exceptions'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {st === 'all'
                ? lang === 'ar'
                  ? 'الكل'
                  : 'All'
                : st === 'live'
                  ? t.statusLive
                  : st === 'upcoming'
                    ? t.upcomingMatchesTitle
                    : st === 'completed'
                      ? t.completedMatchesTitle
                      : t.statusExceptionsFilter}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label={t.allLeagues}
            value={leagueFilter}
            onChange={(e) => setLeagueFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
          >
            <option value="all">{t.allLeagues}</option>
            {leagues.map((l) => (
              <option key={l.id} value={l.id}>
                {lang === 'ar' ? l.nameAr : l.nameEn}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchTeamsPlaceholder}
              className="ps-8 pe-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 w-52"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Match Feed Table */}
        <div
          className={`${
            selectedMatch ? 'lg:col-span-7' : 'lg:col-span-12'
          } rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden`}
        >
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              {t.emptyMatches}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((m) => (
                <div
                  key={m.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
                      <span>{getLeagueName(m.leagueId)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatMatchDateTime(m.kickoffIso, lang)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          m.status === 'live'
                            ? 'text-rose-500 font-semibold'
                            : m.status === 'completed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {m.status === 'live' && <Radio className="w-3 h-3 inline me-1" />}
                        {statusLabel(m.status, m.authoritativeStatus)}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-3">
                      <span>{m.homeTeamName}</span>
                      <span className="font-mono-tabular text-base text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                        {m.homeScore !== null && m.awayScore !== null ? (
                          <>
                            <span>{m.homeScore}</span>
                            <span>–</span>
                            <span>{m.awayScore}</span>
                          </>
                        ) : (
                          'vs'
                        )}
                      </span>
                      <span>{m.awayTeamName}</span>
                      {m.homeHalfScore != null && m.awayHalfScore != null && (
                        <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5">
                          <span>(HT</span>
                          <span>{m.homeHalfScore}</span>
                          <span>–</span>
                          <span>{m.awayHalfScore})</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isUpcomingStatus(m.status) && new Date(m.kickoffIso).getTime() > Date.now() && (
                      <button
                        type="button"
                        onClick={() => onOpenPrediction(m.id)}
                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                      >
                        {t.navPredictions}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleInspectTelemetry(m)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60 transition-colors whitespace-nowrap shrink-0"
                    >
                      {t.inspectTelemetry}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Live Telemetry & Provenance Inspector */}
        {selectedMatch && (
          <aside className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 self-start">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {selectedMatch.homeTeamName} vs {selectedMatch.awayTeamName}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-tabular">
                  {getLeagueName(selectedMatch.leagueId)} · {formatMatchDateTime(selectedMatch.kickoffIso, lang)}
                </div>
              </div>
              <button
                type="button"
                aria-label={t.closeBtn}
                onClick={() => setSelectedMatch(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingTelemetry && (
              <div className="py-6 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Clock className="w-4 h-4 animate-spin" />
                <span>{t.loadingData}</span>
              </div>
            )}

            {telemetryError && (
              <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-400">
                {t.errorPrefix}: {telemetryError}
              </div>
            )}

            {!loadingTelemetry && telemetry && (
              <div className="space-y-5">
                {/* Observed Live Facts */}
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t.observedFactsTitle}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-200 dark:border-slate-800 py-3 font-mono-tabular">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{t.possessionLabel}: </span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {telemetry.homePossession !== undefined
                          ? `${telemetry.homePossession}% / ${telemetry.awayPossession}%`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{t.shotsLabel}: </span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {telemetry.homeShots !== undefined
                          ? `${telemetry.homeShots} / ${telemetry.awayShots}`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{t.shotsOnTargetLabel}: </span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {telemetry.homeShotsOnTarget !== undefined
                          ? `${telemetry.homeShotsOnTarget} / ${telemetry.awayShotsOnTarget}`
                          : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">{t.cardsLabel}: </span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {telemetry.homeYellowCards}/{telemetry.homeRedCards} –{' '}
                        {telemetry.awayYellowCards}/{telemetry.awayRedCards}
                      </span>
                    </div>
                  </div>
                </div>

                {/* In-Play Bayesian Estimate (strictly separated from observed facts) */}
                {liveEstimate && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {t.inPlayEstimateTitle}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs font-mono-tabular">
                      <div>
                        {t.homeWin}: {(liveEstimate.homeWinProb * 100).toFixed(1)}%
                      </div>
                      <div>
                        {t.draw}: {(liveEstimate.drawProb * 100).toFixed(1)}%
                      </div>
                      <div>
                        {t.awayWin}: {(liveEstimate.awayWinProb * 100).toFixed(1)}%
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                      Rem xG: {liveEstimate.remainingLambdaH} – {liveEstimate.remainingLambdaA}
                    </div>
                  </div>
                )}

                {/* Events Timeline */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {t.matchEventsTitle}
                  </div>
                  {telemetry.events.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.noEventsAvailable}
                    </p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {telemetry.events.map((ev) => (
                        <div key={ev.id} className="py-2 flex items-center justify-between gap-2">
                          <span className="font-mono-tabular text-slate-500 dark:text-slate-400 w-9 shrink-0">
                            {ev.minute}&apos;
                          </span>
                          <span className="flex-1 text-slate-800 dark:text-slate-200 truncate">
                            {ev.playerName} ({ev.teamSide === 'home' ? selectedMatch.homeTeamName : selectedMatch.awayTeamName})
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 shrink-0">
                            {ev.detail || ev.type}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Data Provenance */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                {t.provenanceTitle}
              </div>
              <div>
                {t.sourceLabel}: {selectedMatch.provenance.sourceName} ({selectedMatch.provenance.sourceId})
              </div>
              <div className="font-mono-tabular">
                {t.collectedAtLabel}: {formatMatchDateTime(selectedMatch.provenance.collectedAt, lang)} ·{' '}
                {t.validationLabel}: {selectedMatch.provenance.validationStatus}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
