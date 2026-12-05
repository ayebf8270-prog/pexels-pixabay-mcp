import React, { useState } from 'react';
import { Heart, Search, Sparkles } from 'lucide-react';
import type {
  Language,
  LeagueInfo,
  TeamAnalysisProfile,
  TeamStandingRow,
} from '../engine/types.ts';
import type { TranslationBundle } from '../i18n/translations.ts';
import { fetchJsonSafe } from '../lib/http.ts';

interface SemanticResultItem {
  id: string;
  kind: 'team' | 'match';
  title: string;
  subtitle: string;
  leagueId: string;
  similarity: number;
}

interface TeamsSearchViewProps {
  t: TranslationBundle;
  lang: Language;
  leagues: LeagueInfo[];
  standings: TeamStandingRow[];
  teamProfiles: TeamAnalysisProfile[];
  watchlistIds: Set<string>;
  onToggleWatchlist: (team: TeamAnalysisProfile) => Promise<void>;
}

export const TeamsSearchView: React.FC<TeamsSearchViewProps> = ({
  t,
  lang,
  leagues,
  standings,
  teamProfiles,
  watchlistIds,
  onToggleWatchlist,
}) => {
  const [leagueId, setLeagueId] = useState<string>(leagues[0]?.id ?? 'eng.1');
  const [selectedTeamId, setSelectedTeamId] = useState<string>(
    teamProfiles[0]?.teamId ?? '',
  );

  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);
  const [semanticResults, setSemanticResults] = useState<SemanticResultItem[]>([]);
  const [semanticModel, setSemanticModel] = useState<string | null>(null);

  const leagueStandings = standings
    .filter((s) => s.leagueId === leagueId)
    .sort((a, b) => a.rank - b.rank);

  const activeProfile =
    teamProfiles.find((p) => p.teamId === selectedTeamId) ??
    teamProfiles.find((p) => p.leagueId === leagueId) ??
    teamProfiles[0];

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!semanticQuery.trim()) return;
    setSemanticLoading(true);
    setSemanticError(null);
    try {
      const data = await fetchJsonSafe<{ results?: SemanticResultItem[]; model?: string }>(
        '/api/ai/semantic-match',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: semanticQuery.trim(), language: lang }),
        },
        lang,
      );
      setSemanticResults(data.results ?? []);
      setSemanticModel(data.model ?? 'gemini-embedding-001');
    } catch (err) {
      setSemanticError(err instanceof Error ? err.message : 'Semantic search failed');
    } finally {
      setSemanticLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Gemini Embedding 2 Semantic Search Panel */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-emerald-500" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.semanticSearchTitle}
            </h2>
          </div>
          {semanticModel && (
            <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
              {semanticModel}
            </span>
          )}
        </div>

        <form onSubmit={handleSemanticSearch} className="flex flex-wrap gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
              placeholder={t.semanticPlaceholder}
              className="w-full ps-9 pe-4 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={semanticLoading || !semanticQuery.trim()}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {semanticLoading ? t.loadingData : t.semanticButton}
          </button>
        </form>

        {semanticError && (
          <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-400">
            {t.errorPrefix}: {semanticError}
          </div>
        )}

        {semanticResults.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {semanticResults.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.kind === 'team') {
                    const tid = item.id.replace(/^team:/, '');
                    setLeagueId(item.leagueId);
                    setSelectedTeamId(tid);
                  }
                }}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-start hover:border-emerald-500/60 transition-colors"
              >
                <div className="text-xs font-mono-tabular text-emerald-600 dark:text-emerald-400">
                  {t.similarityScore}: {(item.similarity * 100).toFixed(1)}%
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {item.title}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                  {item.subtitle}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Standings + Deep Team Tactical Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {t.standingsTitle}
            </h2>
            <select
              aria-label={t.standingsTitle}
              value={leagueId}
              onChange={(e) => setLeagueId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            >
              {leagues.map((l) => (
                <option key={l.id} value={l.id}>
                  {lang === 'ar' ? l.nameAr : l.nameEn}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-start font-medium">{t.rankCol}</th>
                  <th className="py-2 text-start font-medium">{t.teamCol}</th>
                  <th className="py-2 text-end font-medium">{t.playedCol}</th>
                  <th className="py-2 text-end font-medium">{t.wonCol}</th>
                  <th className="py-2 text-end font-medium">{t.drawnCol}</th>
                  <th className="py-2 text-end font-medium">{t.lostCol}</th>
                  <th className="py-2 text-end font-medium">{t.gdCol}</th>
                  <th className="py-2 text-end font-medium">{t.ptsCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 font-mono-tabular">
                {leagueStandings.map((row) => {
                  const selected = row.teamId === activeProfile?.teamId;
                  return (
                    <tr
                      key={row.teamId}
                      className={selected ? 'bg-emerald-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}
                    >
                      <td className="py-2.5 text-slate-500 dark:text-slate-400">{row.rank}</td>
                      <td className="py-2.5 font-sans">
                        <button
                          type="button"
                          onClick={() => setSelectedTeamId(row.teamId)}
                          className="font-medium text-slate-900 dark:text-slate-100 hover:text-emerald-600 dark:hover:text-emerald-400 text-start"
                        >
                          {row.teamName}
                        </button>
                      </td>
                      <td className="py-2.5 text-end">{row.played}</td>
                      <td className="py-2.5 text-end">{row.wins}</td>
                      <td className="py-2.5 text-end">{row.draws}</td>
                      <td className="py-2.5 text-end">{row.losses}</td>
                      <td className="py-2.5 text-end">
                        {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                      </td>
                      <td className="py-2.5 text-end font-semibold text-slate-900 dark:text-slate-100">
                        {row.points}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Team Tactical Profile */}
        <section className="lg:col-span-5 p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 self-start">
          {activeProfile ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t.teamProfilesTitle}
                  </div>
                  <h3 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
                    {activeProfile.teamName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(activeProfile)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    watchlistIds.has(activeProfile.teamId)
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" />
                  <span>
                    {watchlistIds.has(activeProfile.teamId) ? t.followingTeam : t.followTeam}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-3 border-y border-slate-200 dark:border-slate-800 text-xs font-mono-tabular">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{t.eloRatingLabel}</div>
                  <div className="mt-1 text-base font-semibold text-emerald-600 dark:text-emerald-400">
                    {activeProfile.eloRating}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{t.attackStrengthLabel}</div>
                  <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeProfile.attackStrength.toFixed(2)}x
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{t.defenseWeaknessLabel}</div>
                  <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeProfile.defenseWeakness.toFixed(2)}x
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">{t.restDaysLabel}</div>
                  <div className="mt-1 text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeProfile.restDays !== null ? `${activeProfile.restDays}d` : '—'}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                {[
                  { label: t.last5Label, w: activeProfile.last5 },
                  { label: t.last10Label, w: activeProfile.last10 },
                  { label: t.last20Label, w: activeProfile.last20 },
                  { label: t.homeSplitLabel, w: activeProfile.homeSplit },
                  { label: t.awaySplitLabel, w: activeProfile.awaySplit },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 font-mono-tabular"
                  >
                    <span className="font-sans font-medium text-slate-700 dark:text-slate-300">
                      {row.label} ({row.w.matchesCount})
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      GF {row.w.goalsScoredAvg} · GA {row.w.goalsConcededAvg} · PPG {row.w.pointsPerGame} · Opp {row.w.avgOpponentElo}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-500">{t.emptyMatches}</p>
          )}
        </section>
      </div>
    </div>
  );
};
