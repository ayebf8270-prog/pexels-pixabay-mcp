import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  Calendar,
  Menu,
  RefreshCw,
  Settings,
  ShieldCheck,
  Target,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import { DashboardView } from './components/DashboardView.tsx';
import { MatchesView } from './components/MatchesView.tsx';
import { ModelLabView } from './components/ModelLabView.tsx';
import {
  NotificationsSettingsView,
  type NotificationItem,
} from './components/NotificationsSettingsView.tsx';
import { PredictionCenterView } from './components/PredictionCenterView.tsx';
import { TeamsSearchView } from './components/TeamsSearchView.tsx';
import type {
  ChallengerEvaluationResult,
  EvaluatedPredictionRecord,
  FootballMatch,
  Language,
  LeagueInfo,
  MatchPrediction,
  ModelVersionReport,
  SplitMetadata,
  TeamAnalysisProfile,
  TeamStandingRow,
  TrackerSummaryReport,
} from './engine/types.ts';
import { formatMatchDateTime, getTranslations } from './i18n/translations.ts';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './lib/firebase.ts';
import { fetchJsonSafe } from './lib/http.ts';

type NavTab =
  | 'dashboard'
  | 'matches'
  | 'predictions'
  | 'analytics'
  | 'teams'
  | 'notifications'
  | 'settings';

interface OverviewPayload {
  leagues: LeagueInfo[];
  standings: TeamStandingRow[];
  matches: FootballMatch[];
  predictions: MatchPrediction[];
  teamProfiles: TeamAnalysisProfile[];
  modelReports: ModelVersionReport[];
  splitMetadata?: SplitMetadata;
  evaluationHistory: EvaluatedPredictionRecord[];
  trackerReport?: TrackerSummaryReport;
  lastChallengerEvaluation: ChallengerEvaluationResult | null;
  lastCollectedAt: string;
}

const OFFLINE_CACHE_KEY = 'fi_offline_overview_v1';
const PREFS_KEY = 'fi_user_prefs_v1';
const SAVED_PREDS_KEY = 'fi_saved_preds_v1';
const WATCHLIST_KEY = 'fi_watchlist_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [lang, setLang] = useState<Language>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return saved.language === 'ar' ? 'ar' : 'en';
    } catch {
      return 'en';
    }
  });
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return saved.theme === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const [notifyMinutesBefore, setNotifyMinutesBefore] = useState<number>(30);
  const [notifyLiveEvents, setNotifyLiveEvents] = useState<boolean>(true);
  const [notifyEvaluations, setNotifyEvaluations] = useState<boolean>(true);

  const [data, setData] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOfflineFallback, setIsOfflineFallback] = useState<boolean>(false);

  const [selectedLeagueId, setSelectedLeagueId] = useState<string>('all');
  const [selectedPredictionMatchId, setSelectedPredictionMatchId] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [savedPredictionIds, setSavedPredictionIds] = useState<Set<string>>(() => {
    try {
      const arr = JSON.parse(localStorage.getItem(SAVED_PREDS_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  });
  const [watchlistIds, setWatchlistIds] = useState<Set<string>>(() => {
    try {
      const arr = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]');
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>([
    {
      id: 'init-1',
      titleEn: 'Chronological Model Evaluation Ready',
      titleAr: 'اكتمل التقييم الزمني للنماذج الإحصائية',
      bodyEn: 'Dixon-Coles + Elo ensemble evaluated out-of-sample across tracked European competitions.',
      bodyAr: 'تم تقييم نموذج ديكسون-كولز وإيلو خارج العينة عبر البطولات الأوروبية المتابعة.',
      createdAt: new Date().toISOString(),
      read: false,
    },
  ]);

  const t = getTranslations(lang);

  // Sync HTML dir/lang/dark class
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          language: lang,
          theme,
          notifyMinutesBefore,
          notifyLiveEvents,
          notifyEvaluations,
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [lang, theme, notifyMinutesBefore, notifyLiveEvents, notifyEvaluations]);

  // Startup Firestore connectivity test & Auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u && u.emailVerified) {
        try {
          const userSnap = await getDoc(doc(db, 'users', u.uid));
          if (userSnap.exists()) {
            const prof = userSnap.data();
            if (prof.language === 'ar' || prof.language === 'en') setLang(prof.language);
            if (typeof prof.notifyMinutesBefore === 'number') {
              setNotifyMinutesBefore(prof.notifyMinutesBefore);
            }
          }
          const predQ = query(
            collection(db, 'users', u.uid, 'savedPredictions'),
            where('userId', '==', u.uid),
            limit(100),
          );
          const predSnap = await getDocs(predQ);
          const nextIds = new Set(savedPredictionIds);
          predSnap.forEach((d) => {
            const mId = d.data().matchId;
            if (typeof mId === 'string') nextIds.add(mId);
          });
          setSavedPredictionIds(nextIds);

          const watchQ = query(
            collection(db, 'users', u.uid, 'watchlist'),
            where('userId', '==', u.uid),
            limit(50),
          );
          const watchSnap = await getDocs(watchQ);
          const nextWatch = new Set(watchlistIds);
          watchSnap.forEach((d) => {
            nextWatch.add(d.id.replace(/__/g, ':'));
          });
          setWatchlistIds(nextWatch);
        } catch (err) {
          console.error('Firestore profile load warning:', err);
        }
      }
    });
    return unsub;
  }, []);

  const loadOverview = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const json = await fetchJsonSafe<OverviewPayload>('/api/football/overview', undefined, lang);
      setData(json);
      setIsOfflineFallback(false);
      try {
        localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(json));
      } catch {
        // ignore quota limits
      }
    } catch (err) {
      const cached = localStorage.getItem(OFFLINE_CACHE_KEY);
      if (cached) {
        setData(JSON.parse(cached));
        setIsOfflineFallback(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Network error');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleRefreshLive = async () => {
    setRefreshing(true);
    try {
      await fetchJsonSafe('/api/football/refresh', { method: 'POST' }, lang);
      await loadOverview();
      setNotifications((prev) => [
        {
          id: `sync-${Date.now()}`,
          titleEn: 'Football Data Synchronized',
          titleAr: 'تم تحديث بيانات المباريات بنجاح',
          bodyEn: 'Latest schedules, standings, and live fixtures synced from verified feeds.',
          bodyAr: 'تمت مزامنة أحدث الجداول والترتيب والمباريات المباشرة من المصادر الموثوقة.',
          createdAt: new Date().toISOString(),
          read: false,
        },
        ...prev,
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setRefreshing(false);
    }
  };

  const handleSavePrediction = async (pred: MatchPrediction) => {
    const next = new Set(savedPredictionIds);
    next.add(pred.matchId);
    setSavedPredictionIds(next);
    localStorage.setItem(SAVED_PREDS_KEY, JSON.stringify(Array.from(next)));

    if (user && user.emailVerified) {
      const safeDocId = pred.matchId.replace(/[^a-zA-Z0-9_-]/g, '_');
      const docPath = `users/${user.uid}/savedPredictions`;
      const nowIso = new Date().toISOString();
      try {
        await setDoc(doc(db, docPath, safeDocId), {
          id: safeDocId,
          userId: user.uid,
          matchId: pred.matchId,
          leagueId: pred.leagueId,
          homeTeam: pred.homeTeamName,
          awayTeam: pred.awayTeamName,
          kickoffIso: pred.kickoffIso,
          modelVersion: pred.modelVersion,
          homeWinProb: pred.homeWinProb,
          drawProb: pred.drawProb,
          awayWinProb: pred.awayWinProb,
          expectedHomeGoals: pred.expectedHomeGoals,
          expectedAwayGoals: pred.expectedAwayGoals,
          bttsProb: pred.bttsProb,
          over25Prob: pred.over25Prob,
          status: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    }
  };

  const handleToggleWatchlist = async (team: TeamAnalysisProfile) => {
    const next = new Set(watchlistIds);
    const exists = next.has(team.teamId);
    if (exists) next.delete(team.teamId);
    else next.add(team.teamId);
    setWatchlistIds(next);
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(Array.from(next)));

    if (user && user.emailVerified) {
      const safeTeamId = team.teamId.replace(/:/g, '__').replace(/[^a-zA-Z0-9_-]/g, '_');
      const docPath = `users/${user.uid}/watchlist`;
      try {
        if (exists) {
          await deleteDoc(doc(db, docPath, safeTeamId));
        } else {
          await setDoc(doc(db, docPath, safeTeamId), {
            teamId: safeTeamId,
            userId: user.uid,
            teamName: team.teamName,
            leagueId: team.leagueId,
            createdAt: new Date().toISOString(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, docPath);
      }
    }
  };

  const handleRunChallenger = async () => {
    const json = await fetchJsonSafe<{
      modelReports: ModelVersionReport[];
      evaluationHistory: EvaluatedPredictionRecord[];
      evaluation: ChallengerEvaluationResult;
    }>('/api/models/evaluate-challenger', { method: 'POST' }, lang);
    setData((prev) =>
      prev
        ? {
            ...prev,
            modelReports: json.modelReports,
            evaluationHistory: json.evaluationHistory,
            lastChallengerEvaluation: json.evaluation,
          }
        : prev,
    );
    if (notifyEvaluations) {
      setNotifications((prev) => [
        {
          id: `eval-${Date.now()}`,
          titleEn: 'Model Challenger Evaluation Completed',
          titleAr: 'اكتمل اختبار وترقية النماذج الإحصائية',
          bodyEn: json.evaluation.reasonEn,
          bodyAr: json.evaluation.reasonAr,
          createdAt: new Date().toISOString(),
          read: false,
        },
        ...prev,
      ]);
    }
  };

  const handleTriggerSampleNotification = () => {
    const samplePred = data?.predictions[0];
    const item: NotificationItem = {
      id: `alert-${Date.now()}`,
      titleEn: samplePred
        ? `Match starts in ${notifyMinutesBefore} minutes: ${samplePred.homeTeamName} vs ${samplePred.awayTeamName}`
        : `Match starts in ${notifyMinutesBefore} minutes`,
      titleAr: samplePred
        ? `تبدأ المباراة خلال ${notifyMinutesBefore} دقيقة: ${samplePred.homeTeamName} ضد ${samplePred.awayTeamName}`
        : `تبدأ المباراة خلال ${notifyMinutesBefore} دقيقة`,
      bodyEn: samplePred
        ? `Statistical analysis: Home ${(samplePred.homeWinProb * 100).toFixed(0)}%, Draw ${(samplePred.drawProb * 100).toFixed(0)}%, Away ${(samplePred.awayWinProb * 100).toFixed(0)}%. Confidence: ${samplePred.confidenceLevel}.`
        : 'Statistical analysis updated.',
      bodyAr: samplePred
        ? `التحليل الإحصائي: فوز المضيف ${(samplePred.homeWinProb * 100).toFixed(0)}%، تعادل ${(samplePred.drawProb * 100).toFixed(0)}%، فوز الضيف ${(samplePred.awayWinProb * 100).toFixed(0)}%.`
        : 'تم تحديث التحليل الإحصائي.',
      createdAt: new Date().toISOString(),
      read: false,
    };
    setNotifications((prev) => [item, ...prev]);

    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(lang === 'ar' ? item.titleAr : item.titleEn, {
        body: lang === 'ar' ? item.bodyAr : item.bodyEn,
      });
    } else if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  };

  const handleSignIn = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user && cred.user.emailVerified) {
      await setDoc(
        doc(db, 'users', cred.user.uid),
        {
          uid: cred.user.uid,
          language: lang,
          notifyMinutesBefore,
          notifyLiveEvents,
          notifyEvaluations,
          updatedAt: new Date().toISOString(),
        },
        { merge: true },
      );
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: t.navDashboard, icon: <Activity className="w-4 h-4" /> },
    { id: 'matches', label: t.navMatches, icon: <Calendar className="w-4 h-4" /> },
    { id: 'predictions', label: t.navPredictions, icon: <Target className="w-4 h-4" /> },
    { id: 'analytics', label: t.navAnalytics, icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'teams', label: t.navTeams, icon: <Users className="w-4 h-4" /> },
    { id: 'notifications', label: t.navNotifications, icon: <Bell className="w-4 h-4" /> },
    { id: 'settings', label: t.navSettings, icon: <Settings className="w-4 h-4" /> },
  ];

  const championReport = data?.modelReports.find((r) => r.isActiveChampion);
  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-e border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
          <span className="text-base font-bold tracking-tight whitespace-nowrap truncate">
            {t.appName}
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="text-xs font-mono-tabular opacity-90">{unreadCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <div>{isOfflineFallback ? t.offlineMode : t.lastUpdated}</div>
          {data?.lastCollectedAt && (
            <div className="font-mono-tabular">
              {formatMatchDateTime(data.lastCollectedAt, lang)}
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-e border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="font-bold text-base">{t.appName}</span>
              <button
                type="button"
                aria-label={t.closeBtn}
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg ${
                    activeTab === item.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Brand/Context — Quick Language — 1 Primary Action */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold truncate">
              {navItems.find((n) => n.id === activeTab)?.label ?? t.appName}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60 whitespace-nowrap shrink-0"
            >
              {lang === 'en' ? 'العربية' : 'English'}
            </button>

            <button
              type="button"
              onClick={handleRefreshLive}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? t.syncing : t.syncLiveData}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {loading && !data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 rounded-xl bg-slate-200 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : errorMsg && !data ? (
            <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-rose-500/40 space-y-3">
              <div className="text-sm font-semibold text-rose-500">
                {t.errorPrefix}: {errorMsg}
              </div>
              <button
                type="button"
                onClick={loadOverview}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white"
              >
                {t.retryBtn}
              </button>
            </div>
          ) : (
            data && (
              <>
                {activeTab === 'dashboard' && (
                  <DashboardView
                    t={t}
                    lang={lang}
                    leagues={data.leagues}
                    selectedLeagueId={selectedLeagueId}
                    onSelectLeague={setSelectedLeagueId}
                    matches={data.matches}
                    predictions={data.predictions}
                    standings={data.standings}
                    championReport={championReport}
                    onOpenPrediction={(matchId) => {
                      setSelectedPredictionMatchId(matchId);
                      setActiveTab('predictions');
                    }}
                    onOpenMatches={() => setActiveTab('matches')}
                    onOpenAnalytics={() => setActiveTab('analytics')}
                    onOpenTeamSearch={() => setActiveTab('teams')}
                  />
                )}

                {activeTab === 'matches' && (
                  <MatchesView
                    t={t}
                    lang={lang}
                    leagues={data.leagues}
                    matches={data.matches}
                    onOpenPrediction={(matchId) => {
                      setSelectedPredictionMatchId(matchId);
                      setActiveTab('predictions');
                    }}
                  />
                )}

                {activeTab === 'predictions' && (
                  <PredictionCenterView
                    t={t}
                    lang={lang}
                    leagues={data.leagues}
                    matches={data.matches}
                    predictions={data.predictions}
                    selectedMatchId={selectedPredictionMatchId}
                    onSelectMatchId={setSelectedPredictionMatchId}
                    savedPredictionIds={savedPredictionIds}
                    onSavePrediction={handleSavePrediction}
                  />
                )}

                {activeTab === 'analytics' && (
                  <ModelLabView
                    t={t}
                    lang={lang}
                    leagues={data.leagues}
                    modelReports={data.modelReports}
                    splitMetadata={data.splitMetadata}
                    trackerReport={data.trackerReport}
                    evaluationHistory={data.evaluationHistory}
                    lastChallengerEvaluation={data.lastChallengerEvaluation}
                    onRunChallengerEvaluation={handleRunChallenger}
                  />
                )}

                {activeTab === 'teams' && (
                  <TeamsSearchView
                    t={t}
                    lang={lang}
                    leagues={data.leagues}
                    standings={data.standings}
                    teamProfiles={data.teamProfiles}
                    watchlistIds={watchlistIds}
                    onToggleWatchlist={handleToggleWatchlist}
                  />
                )}

                {(activeTab === 'notifications' || activeTab === 'settings') && (
                  <NotificationsSettingsView
                    mode={activeTab}
                    t={t}
                    lang={lang}
                    onChangeLang={setLang}
                    theme={theme}
                    onChangeTheme={setTheme}
                    notifyMinutesBefore={notifyMinutesBefore}
                    onChangeNotifyMinutes={setNotifyMinutesBefore}
                    notifyLiveEvents={notifyLiveEvents}
                    onChangeNotifyLive={setNotifyLiveEvents}
                    notifyEvaluations={notifyEvaluations}
                    onChangeNotifyEval={setNotifyEvaluations}
                    notifications={notifications}
                    onTriggerSampleNotification={handleTriggerSampleNotification}
                    onMarkAllRead={() =>
                      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                    }
                    user={user}
                    onSignIn={handleSignIn}
                    onSignOut={handleSignOut}
                    githubRepoUrl="https://github.com/ayebf8270-prog/pexels-pixabay-mcp"
                  />
                )}
              </>
            )
          )}
        </main>
      </div>
    </div>
  );
}
