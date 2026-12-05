import React from 'react';
import { Bell, Download, ExternalLink, LogIn, LogOut, Smartphone } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { Language } from '../engine/types.ts';
import { formatMatchDateTime, type TranslationBundle } from '../i18n/translations.ts';

export interface NotificationItem {
  id: string;
  titleEn: string;
  titleAr: string;
  bodyEn: string;
  bodyAr: string;
  createdAt: string;
  read: boolean;
}

interface NotificationsSettingsViewProps {
  mode: 'notifications' | 'settings';
  t: TranslationBundle;
  lang: Language;
  onChangeLang: (lang: Language) => void;
  theme: 'dark' | 'light';
  onChangeTheme: (theme: 'dark' | 'light') => void;
  notifyMinutesBefore: number;
  onChangeNotifyMinutes: (mins: number) => void;
  notifyLiveEvents: boolean;
  onChangeNotifyLive: (val: boolean) => void;
  notifyEvaluations: boolean;
  onChangeNotifyEval: (val: boolean) => void;
  notifications: NotificationItem[];
  onTriggerSampleNotification: () => void;
  onMarkAllRead: () => void;
  user: User | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  githubRepoUrl: string;
}

export const NotificationsSettingsView: React.FC<NotificationsSettingsViewProps> = ({
  mode,
  t,
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  notifyMinutesBefore,
  onChangeNotifyMinutes,
  notifyLiveEvents,
  onChangeNotifyLive,
  notifyEvaluations,
  onChangeNotifyEval,
  notifications,
  onTriggerSampleNotification,
  onMarkAllRead,
  user,
  onSignIn,
  onSignOut,
  githubRepoUrl,
}) => {
  if (mode === 'notifications') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {t.notificationsTitle}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTriggerSampleNotification}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{t.testNotificationBtn}</span>
            </button>
            <button
              type="button"
              onClick={onMarkAllRead}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
            >
              {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark All Read'}
            </button>
          </div>
        </div>

        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {t.leadTimeLabel}
              </span>
              <select
                value={notifyMinutesBefore}
                onChange={(e) => onChangeNotifyMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                {[15, 30, 60, 120].map((m) => (
                  <option key={m} value={m}>
                    {m} {t.minutesBefore}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-3 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyLiveEvents}
                onChange={(e) => onChangeNotifyLive(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span className="text-xs text-slate-700 dark:text-slate-200">
                {t.notifyLiveLabel}
              </span>
            </label>

            <label className="flex items-center gap-3 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyEvaluations}
                onChange={(e) => onChangeNotifyEval(e.target.checked)}
                className="w-4 h-4 accent-emerald-600"
              />
              <span className="text-xs text-slate-700 dark:text-slate-200">
                {t.notifyEvalLabel}
              </span>
            </label>
          </div>
        </section>

        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800">
          {notifications.map((n) => (
            <div key={n.id} className="p-4 flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {lang === 'ar' ? n.titleAr : n.titleEn}
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'ar' ? n.bodyAr : n.bodyEn}
                </div>
              </div>
              <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400 shrink-0">
                {formatMatchDateTime(n.createdAt, lang)}
              </span>
            </div>
          ))}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
        {t.settingsTitle}
      </h2>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Language & Theme */}
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="space-y-2">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.languageLabel}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  lang === 'en'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                English (LTR)
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('ar')}
                className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  lang === 'ar'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                العربية (RTL)
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.themeLabel}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangeTheme('dark')}
                className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  theme === 'dark'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {t.themeDark}
              </button>
              <button
                type="button"
                onClick={() => onChangeTheme('light')}
                className={`px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  theme === 'light'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {t.themeLight}
              </button>
            </div>
          </div>
        </section>

        {/* Cloud Sync & Data Export */}
        <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5">
          <div className="space-y-2">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.cloudSyncTitle}
            </div>
            {user ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {t.signedInAs}: {user.email}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.signOut}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t.signInGoogle}</span>
              </button>
            )}
          </div>

          <div className="space-y-2 pt-4 border-t border-slate-200 dark:border-slate-800">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.exportTitle}
            </div>
            <div className="flex items-center gap-3">
              <a
                href="/api/export/json"
                download="football-intelligence-export.json"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.exportJson}</span>
              </a>
              <a
                href="/api/export/csv"
                download="football-intelligence-evaluations.csv"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.exportCsv}</span>
              </a>
            </div>
          </div>
        </section>
      </div>

      {/* Android Kotlin + GitHub Actions APK Deliverable */}
      <section className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Smartphone className="w-4 h-4 text-emerald-500" />
            <span>{t.androidDeliverableTitle}</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.androidDeliverableDesc}
          </p>
        </div>

        <a
          href={githubRepoUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 hover:border-emerald-500/60 whitespace-nowrap shrink-0"
        >
          <span>{t.viewGithubRepo}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </section>
    </div>
  );
};
