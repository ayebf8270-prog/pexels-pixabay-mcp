import type { Language } from '../engine/types.ts';

export interface TranslationBundle {
  appName: string;
  navDashboard: string;
  navMatches: string;
  navPredictions: string;
  navAnalytics: string;
  navTeams: string;
  navNotifications: string;
  navSettings: string;
  syncLiveData: string;
  syncing: string;
  lastUpdated: string;
  offlineMode: string;
  allLeagues: string;
  kpiLogLoss: string;
  kpiBrierScore: string;
  kpiAccuracy: string;
  kpiMatchesTracked: string;
  featuredMatchTitle: string;
  liveMatchesTitle: string;
  noLiveMatches: string;
  upcomingMatchesTitle: string;
  completedMatchesTitle: string;
  statusLive: string;
  statusScheduled: string;
  statusTimed: string;
  statusCompleted: string;
  statusPostponed: string;
  statusCancelled: string;
  statusAbandoned: string;
  statusUnknown: string;
  statusExceptionsFilter: string;
  mostLikelyLabel: string;
  drawOutcomeBadge: string;
  homeWin: string;
  draw: string;
  awayWin: string;
  expectedGoals: string;
  topScorelines: string;
  overUnder: string;
  btts: string;
  firstHalf: string;
  dataQuality: string;
  qualityHigh: string;
  qualityModerate: string;
  qualityInsufficient: string;
  confidenceLabel: string;
  confHigh: string;
  confModerate: string;
  confLow: string;
  confInsufficient: string;
  uncertaintyLabel: string;
  modelVersion: string;
  statisticalExplanation: string;
  disclaimerNote: string;
  h2hTitle: string;
  oddsAnalyzerTitle: string;
  oddsHomeLabel: string;
  oddsDrawLabel: string;
  oddsAwayLabel: string;
  overroundLabel: string;
  fairImpliedLabel: string;
  modelEdgeLabel: string;
  quarterKellyLabel: string;
  complianceOddsNote: string;
  savePrediction: string;
  savedToTracker: string;
  runMatchResearch: string;
  researchRunning: string;
  researchSources: string;
  inspectTelemetry: string;
  observedFactsTitle: string;
  inPlayEstimateTitle: string;
  shotsLabel: string;
  shotsOnTargetLabel: string;
  possessionLabel: string;
  cornersLabel: string;
  cardsLabel: string;
  matchEventsTitle: string;
  noEventsAvailable: string;
  provenanceTitle: string;
  sourceLabel: string;
  collectedAtLabel: string;
  validationLabel: string;
  runChallengerEval: string;
  evaluatingModels: string;
  modelComparisonTitle: string;
  calibrationTitle: string;
  calibrationSubtitle: string;
  leaguePerfTitle: string;
  outcomeMetricsTitle: string;
  predictionHistoryTitle: string;
  filterAll: string;
  filterCorrect: string;
  filterMisses: string;
  teamProfilesTitle: string;
  standingsTitle: string;
  semanticSearchTitle: string;
  semanticPlaceholder: string;
  semanticButton: string;
  similarityScore: string;
  last5Label: string;
  last10Label: string;
  last20Label: string;
  homeSplitLabel: string;
  awaySplitLabel: string;
  restDaysLabel: string;
  eloRatingLabel: string;
  attackStrengthLabel: string;
  defenseWeaknessLabel: string;
  followTeam: string;
  followingTeam: string;
  notificationsTitle: string;
  testNotificationBtn: string;
  leadTimeLabel: string;
  minutesBefore: string;
  notifyLiveLabel: string;
  notifyEvalLabel: string;
  settingsTitle: string;
  languageLabel: string;
  themeLabel: string;
  themeDark: string;
  themeLight: string;
  cloudSyncTitle: string;
  signInGoogle: string;
  signOut: string;
  signedInAs: string;
  exportTitle: string;
  exportJson: string;
  exportCsv: string;
  androidDeliverableTitle: string;
  androidDeliverableDesc: string;
  viewGithubRepo: string;
  searchTeamsPlaceholder: string;
  emptyMatches: string;
  retryBtn: string;
  closeBtn: string;
  rankCol: string;
  teamCol: string;
  playedCol: string;
  wonCol: string;
  drawnCol: string;
  lostCol: string;
  gdCol: string;
  ptsCol: string;
  matchCol: string;
  scoreCol: string;
  predictedCol: string;
  actualCol: string;
  precisionCol: string;
  recallCol: string;
  coverageCol: string;
  accuracyCol: string;
  loadingData: string;
  errorPrefix: string;
  confidenceTiersTitle: string;
  confidenceTiersSubtitle: string;
  doubleChanceTitle: string;
  drawNoBetTitle: string;
  selectiveQualifiedBadge: string;
  splitBannerTitle: string;
  macroF1Label: string;
  confusionMatrixTitle: string;
  confRangePerfTitle: string;
  periodPerfTitle: string;
  teamPerfTitle: string;
  diagnosticsTitle: string;
  trackerTitle: string;
  trackerSubtitle: string;
  trackerPending: string;
  trackerSettled: string;
  trackerVoid: string;
  predTimestampCol: string;
}

const EN: TranslationBundle = {
  appName: 'Football Intelligence',
  navDashboard: 'Dashboard',
  navMatches: 'Matches & Live',
  navPredictions: 'Prediction Center',
  navAnalytics: 'Model Lab',
  navTeams: 'Teams & Search',
  navNotifications: 'Notifications',
  navSettings: 'Settings & APK',
  syncLiveData: 'Sync Data',
  syncing: 'Syncing...',
  lastUpdated: 'Updated',
  offlineMode: 'Offline Cache',
  allLeagues: 'All Competitions',
  kpiLogLoss: 'Champion Log Loss',
  kpiBrierScore: 'Brier Score',
  kpiAccuracy: 'Chronological Accuracy',
  kpiMatchesTracked: 'Verified Matches',
  featuredMatchTitle: 'Featured Statistical Matchup',
  liveMatchesTitle: 'Live Match Monitor',
  noLiveMatches: 'No matches currently in play across tracked competitions.',
  upcomingMatchesTitle: 'Upcoming Fixtures',
  completedMatchesTitle: 'Completed Matches',
  statusLive: 'Live',
  statusScheduled: 'Scheduled',
  statusTimed: 'Timed',
  statusCompleted: 'Finished',
  statusPostponed: 'Postponed',
  statusCancelled: 'Cancelled',
  statusAbandoned: 'Abandoned',
  statusUnknown: 'Unknown',
  statusExceptionsFilter: 'Postponed / Cancelled',
  mostLikelyLabel: 'Most Likely Outcome',
  drawOutcomeBadge: 'DRAW',
  homeWin: 'Home Win',
  draw: 'Draw',
  awayWin: 'Away Win',
  expectedGoals: 'Expected Goals (xG)',
  topScorelines: 'Most Probable Scorelines',
  overUnder: 'Totals (Over / Under)',
  btts: 'Both Teams To Score',
  firstHalf: 'First Half (1H) Outcome',
  dataQuality: 'Data Quality',
  qualityHigh: 'High Sample',
  qualityModerate: 'Moderate Sample',
  qualityInsufficient: 'Insufficient Data',
  confidenceLabel: 'Confidence',
  confHigh: 'High',
  confModerate: 'Moderate',
  confLow: 'Low',
  confInsufficient: 'Insufficient Data',
  uncertaintyLabel: 'Entropy Uncertainty',
  modelVersion: 'Model',
  statisticalExplanation: 'Statistical Rationale',
  disclaimerNote: 'Probabilities represent calibrated statistical distributions, not guaranteed match outcomes.',
  h2hTitle: 'Head-to-Head History',
  oddsAnalyzerTitle: 'Market Odds & 1xBet Edge Analyzer',
  oddsHomeLabel: 'Home Odds',
  oddsDrawLabel: 'Draw Odds',
  oddsAwayLabel: 'Away Odds',
  overroundLabel: 'Bookmaker Overround',
  fairImpliedLabel: 'Fair Implied Prob',
  modelEdgeLabel: 'Model Edge',
  quarterKellyLabel: 'Analytical 1/4 Kelly',
  complianceOddsNote: 'Analytical comparison only. Does not connect to private bookmaker accounts or place bets.',
  savePrediction: 'Save Prediction',
  savedToTracker: 'Prediction Saved',
  runMatchResearch: 'Run Squad & News Research',
  researchRunning: 'Researching live sources...',
  researchSources: 'Verified Web Citations',
  inspectTelemetry: 'Live Telemetry',
  observedFactsTitle: 'Observed Live Facts',
  inPlayEstimateTitle: 'In-Play Bayesian Estimate',
  shotsLabel: 'Total Shots',
  shotsOnTargetLabel: 'Shots on Target',
  possessionLabel: 'Possession %',
  cornersLabel: 'Corners',
  cardsLabel: 'Cards (Y / R)',
  matchEventsTitle: 'Match Timeline Events',
  noEventsAvailable: 'Detailed event feed unavailable for this fixture.',
  provenanceTitle: 'Data Provenance & Validation',
  sourceLabel: 'Source',
  collectedAtLabel: 'Collected',
  validationLabel: 'Validation',
  runChallengerEval: 'Run Challenger Evaluation',
  evaluatingModels: 'Evaluating Chronologically...',
  modelComparisonTitle: 'Model Version Comparison (Strict Chronological Out-of-Sample)',
  calibrationTitle: 'Probability Calibration Curve',
  calibrationSubtitle: 'Predicted probability deciles vs observed outcome frequencies (diagonal = ideal calibration)',
  leaguePerfTitle: 'Performance by Competition',
  outcomeMetricsTitle: 'Precision & Recall by Outcome',
  predictionHistoryTitle: 'Unfiltered Historical Evaluations',
  filterAll: 'All Evaluations',
  filterCorrect: 'Accurate Calls',
  filterMisses: 'Prediction Misses',
  teamProfilesTitle: 'Team Tactical Profiles',
  standingsTitle: 'Competition Standings',
  semanticSearchTitle: 'Semantic Tactical Search (Gemini Embedding)',
  semanticPlaceholder: 'e.g. dominant home attack with high scoring matches...',
  semanticButton: 'Search Matches & Teams',
  similarityScore: 'Cosine Similarity',
  last5Label: 'Last 5',
  last10Label: 'Last 10',
  last20Label: 'Last 20',
  homeSplitLabel: 'Home Split',
  awaySplitLabel: 'Away Split',
  restDaysLabel: 'Rest Days',
  eloRatingLabel: 'Elo Rating',
  attackStrengthLabel: 'Attack Index',
  defenseWeaknessLabel: 'Defense Index',
  followTeam: 'Follow Team',
  followingTeam: 'Following',
  notificationsTitle: 'Intelligent Notification Center',
  testNotificationBtn: 'Trigger Sample Alert',
  leadTimeLabel: 'Pre-Match Alert Timing',
  minutesBefore: 'minutes before kickoff',
  notifyLiveLabel: 'Live Match Goal & Red Card Alerts',
  notifyEvalLabel: 'Post-Match Prediction Evaluation Alerts',
  settingsTitle: 'System Settings & Delivery',
  languageLabel: 'Interface Language & Layout',
  themeLabel: 'Appearance Theme',
  themeDark: 'Dark Slate',
  themeLight: 'Light Paper',
  cloudSyncTitle: 'Cloud Backup & Authentication',
  signInGoogle: 'Sign In with Google',
  signOut: 'Sign Out',
  signedInAs: 'Signed in as',
  exportTitle: 'Historical Database Export',
  exportJson: 'Export JSON',
  exportCsv: 'Export CSV',
  androidDeliverableTitle: 'Android Kotlin App & GitHub APK Pipeline',
  androidDeliverableDesc: 'Native Kotlin + Jetpack Compose + Material 3 + Room + WorkManager source code and automated GitHub Actions APK build workflow.',
  viewGithubRepo: 'Open GitHub Repository',
  searchTeamsPlaceholder: 'Filter by club name...',
  emptyMatches: 'No matches found for the selected filter.',
  retryBtn: 'Retry',
  closeBtn: 'Close',
  rankCol: '#',
  teamCol: 'Club',
  playedCol: 'MP',
  wonCol: 'W',
  drawnCol: 'D',
  lostCol: 'L',
  gdCol: 'GD',
  ptsCol: 'Pts',
  matchCol: 'Match',
  scoreCol: 'Score',
  predictedCol: 'Predicted',
  actualCol: 'Actual',
  precisionCol: 'Precision',
  recallCol: 'Recall',
  coverageCol: 'Coverage',
  accuracyCol: 'Accuracy',
  loadingData: 'Loading football intelligence data...',
  errorPrefix: 'Error',
  confidenceTiersTitle: 'Selective Confidence Tiers (Accuracy vs Coverage)',
  confidenceTiersSubtitle: 'Raw 1X2 across every fixture averages ~50–52% due to draws. Filtering only high-confidence picks (>=55%) or Double Chance (>=78%) raises verified out-of-sample hit rate.',
  doubleChanceTitle: 'Double Chance (1X / X2 / 12)',
  drawNoBetTitle: 'Draw No Bet (DNB)',
  selectiveQualifiedBadge: 'Selective High-Confidence (>=55%)',
  splitBannerTitle: 'Strict Chronological Split (Zero Future Leakage)',
  macroF1Label: 'Macro F1',
  confusionMatrixTitle: '3x3 Confusion Matrix (Actual rows x Predicted cols)',
  confRangePerfTitle: 'Confidence Range Calibration Audit',
  periodPerfTitle: 'Performance by Time Period',
  teamPerfTitle: 'Performance by Club (>= 4 Holdout Matches)',
  diagnosticsTitle: 'Model Error & Overconfidence Diagnostics',
  trackerTitle: 'Immutable Pre-Kickoff Prediction Accuracy Tracker',
  trackerSubtitle: 'Saved strictly before kickoff and settled automatically after final whistle. Original pre-match probabilities are never overwritten.',
  trackerPending: 'Pending',
  trackerSettled: 'Settled',
  trackerVoid: 'Void',
  predTimestampCol: 'Predicted At',
};

const AR: TranslationBundle = {
  appName: 'ذكاء كرة القدم',
  navDashboard: 'لوحة القيادة',
  navMatches: 'المباريات والبث',
  navPredictions: 'مركز التوقعات',
  navAnalytics: 'مختبر النماذج',
  navTeams: 'الفرق والبحث',
  navNotifications: 'التنبيهات',
  navSettings: 'الإعدادات و APK',
  syncLiveData: 'تحديث البيانات',
  syncing: 'جارٍ التحديث...',
  lastUpdated: 'آخر تحديث',
  offlineMode: 'وضع عدم الاتصال',
  allLeagues: 'جميع البطولات',
  kpiLogLoss: 'مقياس Log Loss',
  kpiBrierScore: 'مؤشر Brier Score',
  kpiAccuracy: 'الدقة الزمنية الصارمة',
  kpiMatchesTracked: 'المباريات الموثقة',
  featuredMatchTitle: 'المواجهة الإحصائية الأبرز',
  liveMatchesTitle: 'مراقب المباريات المباشرة',
  noLiveMatches: 'لا توجد مباريات جارية حالياً في البطولات المتابعة.',
  upcomingMatchesTitle: 'المباريات القادمة',
  completedMatchesTitle: 'المباريات المنتهية',
  statusLive: 'مباشر',
  statusScheduled: 'مجدولة',
  statusTimed: 'محددة الوقت',
  statusCompleted: 'منتهية',
  statusPostponed: 'مؤجلة',
  statusCancelled: 'ملغاة',
  statusAbandoned: 'متوقفة',
  statusUnknown: 'غير مؤكدة',
  statusExceptionsFilter: 'مؤجلة / ملغاة',
  mostLikelyLabel: 'النتيجة الأرجح',
  drawOutcomeBadge: 'تعادل (DRAW)',
  homeWin: 'فوز المضيف',
  draw: 'تعادل',
  awayWin: 'فوز الضيف',
  expectedGoals: 'الأهداف المتوقعة (xG)',
  topScorelines: 'النتائج الأكثر احتمالاً',
  overUnder: 'مجموع الأهداف (أكثر / أقل)',
  btts: 'تسجيل الفريقين معاً',
  firstHalf: 'نتيجة الشوط الأول',
  dataQuality: 'جودة البيانات',
  qualityHigh: 'عينة عالية',
  qualityModerate: 'عينة متوسطة',
  qualityInsufficient: 'بيانات غير كافية',
  confidenceLabel: 'مستوى الثقة',
  confHigh: 'مرتفع',
  confModerate: 'متوسط',
  confLow: 'منخفض',
  confInsufficient: 'بيانات غير كافية',
  uncertaintyLabel: 'مؤشر عدم اليقين',
  modelVersion: 'النموذج',
  statisticalExplanation: 'التفسير الإحصائي',
  disclaimerNote: 'الاحتمالات تعكس توزيعات إحصائية معايرة وليست نتائج مضمونة.',
  h2hTitle: 'سجل المواجهات المباشرة',
  oddsAnalyzerTitle: 'محلل احتمالات السوق و 1xBet',
  oddsHomeLabel: 'احتمال المضيف',
  oddsDrawLabel: 'احتمال التعادل',
  oddsAwayLabel: 'احتمال الضيف',
  overroundLabel: 'هامش المراهن',
  fairImpliedLabel: 'الاحتمال الضمني العادل',
  modelEdgeLabel: 'أفضلية النموذج',
  quarterKellyLabel: 'معيار كيلي الربع تحليلياً',
  complianceOddsNote: 'أداة تحليل إحصائي فقط؛ لا تتصل بحسابات مراهنة ولا تنفذ أي رهانات.',
  savePrediction: 'حفظ التوقع',
  savedToTracker: 'تم حفظ التوقع',
  runMatchResearch: 'بحث أخبار التشكيلة والإصابات',
  researchRunning: 'جارٍ البحث في المصادر الموثوقة...',
  researchSources: 'المصادر المستشهد بها',
  inspectTelemetry: 'تفاصيل البث',
  observedFactsTitle: 'الوقائع المباشرة المرصودة',
  inPlayEstimateTitle: 'التقدير البايزي أثناء اللعب',
  shotsLabel: 'إجمالي التسديدات',
  shotsOnTargetLabel: 'التسديدات على المرمى',
  possessionLabel: 'نسبة الاستحواذ',
  cornersLabel: 'الركنيات',
  cardsLabel: 'البطاقات (صفراء / حمراء)',
  matchEventsTitle: 'الجدول الزمني لأحداث المباراة',
  noEventsAvailable: 'تفاصيل الأحداث اللحظية غير متوفرة لهذه المباراة.',
  provenanceTitle: 'مصدر البيانات والتحقق',
  sourceLabel: 'المصدر',
  collectedAtLabel: 'وقت الجمع',
  validationLabel: 'حالة التحقق',
  runChallengerEval: 'اختبار وترقية النماذج',
  evaluatingModels: 'جارٍ التقييم الزمني...',
  modelComparisonTitle: 'مقارنة إصدارات النماذج (اختبار زمني خارج العينة)',
  calibrationTitle: 'منحنى معايرة الاحتمالات',
  calibrationSubtitle: 'مقارنة الاحتمالات المتوقعة بالتكرار الفعلي للنتائج (القطر يمثل المعايرة المثالية)',
  leaguePerfTitle: 'الأداء حسب البطولة',
  outcomeMetricsTitle: 'الدقة والاسترجاع حسب النتيجة',
  predictionHistoryTitle: 'سجل التقييمات الكامل (بما في ذلك الإخفاقات)',
  filterAll: 'جميع التقييمات',
  filterCorrect: 'التوقعات الصائبة',
  filterMisses: 'التوقعات الخاطئة',
  teamProfilesTitle: 'الملفات التكتيكية للفرق',
  standingsTitle: 'جدول الترتيب',
  semanticSearchTitle: 'البحث الدلالي التكتيكي (Gemini Embedding)',
  semanticPlaceholder: 'مثال: فريق هجومي قوي على أرضه بمعدل أهداف مرتفع...',
  semanticButton: 'بحث في الفرق والمباريات',
  similarityScore: 'التشابه الدلالي',
  last5Label: 'آخر 5',
  last10Label: 'آخر 10',
  last20Label: 'آخر 20',
  homeSplitLabel: 'على الأرض',
  awaySplitLabel: 'خارج الأرض',
  restDaysLabel: 'أيام الراحة',
  eloRatingLabel: 'تصنيف إيلو',
  attackStrengthLabel: 'مؤشر الهجوم',
  defenseWeaknessLabel: 'مؤشر الدفاع',
  followTeam: 'متابعة الفريق',
  followingTeam: 'تتم المتابعة',
  notificationsTitle: 'مركز التنبيهات الذكي',
  testNotificationBtn: 'إرسال تنبيه تجريبي',
  leadTimeLabel: 'توقيت التنبيه قبل المباراة',
  minutesBefore: 'دقيقة قبل الانطلاق',
  notifyLiveLabel: 'تنبيهات الأهداف والبطاقات الحمراء',
  notifyEvalLabel: 'تنبيهات تقييم التوقعات بعد النهاية',
  settingsTitle: 'إعدادات النظام وتطبيق Android',
  languageLabel: 'لغة الواجهة واتجاه العرض',
  themeLabel: 'مظهر الواجهة',
  themeDark: 'داكن احترافي',
  themeLight: 'فاتح واضح',
  cloudSyncTitle: 'المزامنة السحابية والمصادقة',
  signInGoogle: 'تسجيل الدخول عبر Google',
  signOut: 'تسجيل الخروج',
  signedInAs: 'تم الدخول بحساب',
  exportTitle: 'تصدير قاعدة البيانات التاريخية',
  exportJson: 'تصدير JSON',
  exportCsv: 'تصدير CSV',
  androidDeliverableTitle: 'تطبيق Android (Kotlin) وخط بناء APK',
  androidDeliverableDesc: 'الشيفرة المصدرية الكاملة بلغة Kotlin و Jetpack Compose و Room و WorkManager مع إعداد GitHub Actions لبناء ملف APK تلقائياً.',
  viewGithubRepo: 'فتح مستودع GitHub',
  searchTeamsPlaceholder: 'تصفية باسم الفريق...',
  emptyMatches: 'لا توجد مباريات مطابقة للتصفية الحالية.',
  retryBtn: 'إعادة المحاولة',
  closeBtn: 'إغلاق',
  rankCol: '#',
  teamCol: 'الفريق',
  playedCol: 'لعب',
  wonCol: 'ف',
  drawnCol: 'ت',
  lostCol: 'خ',
  gdCol: 'فارق',
  ptsCol: 'نقاط',
  matchCol: 'المباراة',
  scoreCol: 'النتيجة',
  predictedCol: 'المتوقع',
  actualCol: 'الفعلي',
  precisionCol: 'الدقة',
  recallCol: 'الاسترجاع',
  coverageCol: 'التغطية',
  accuracyCol: 'نسبة الصواب',
  loadingData: 'جارٍ تحميل بيانات ذكاء كرة القدم...',
  errorPrefix: 'خطأ',
  confidenceTiersTitle: 'مستويات الثقة الانتقائية (الدقة مقابل التغطية)',
  confidenceTiersSubtitle: 'دقة 1X2 عبر جميع المباريات تقارب 50–52% بسبب التعادلات؛ بينما انتقاء المباريات عالية الثقة (>=55%) أو الفرصة المزدوجة (>=78%) يرفع الدقة الفعلية خارج العينة.',
  doubleChanceTitle: 'الفرصة المزدوجة (1X / X2 / 12)',
  drawNoBetTitle: 'تعادل لا رهان (DNB)',
  selectiveQualifiedBadge: 'مرشح انتقائي عالي الثقة (>=55%)',
  splitBannerTitle: 'التقسيم الزمني الصارم (تدريب ثم تحقق ثم اختبار معزول)',
  macroF1Label: 'معيار Macro F1',
  confusionMatrixTitle: 'مصفوفة الالتباس 3×3 (الصفوف: الفعلي، الأعمدة: المتوقع)',
  confRangePerfTitle: 'تدقيق المعايرة حسب نطاق الثقة',
  periodPerfTitle: 'الأداء حسب الفترة الزمنية',
  teamPerfTitle: 'الأداء حسب النادي (4 مباريات اختبار فأكثر)',
  diagnosticsTitle: 'تشخيص أخطاء النموذج ونقاط الضعف',
  trackerTitle: 'متتبع دقة التوقعات غير القابل للتعديل',
  trackerSubtitle: 'يُحفظ التوقع قبل الانطلاق حصراً ويُسوّى آلياً بعد نهاية المباراة دون أي تعديل على التوقع الأصلي.',
  trackerPending: 'قيد الانتظار',
  trackerSettled: 'مسوّاة',
  trackerVoid: 'ملغاة',
  predTimestampCol: 'وقت التوقع',
};

export function getTranslations(lang: Language): TranslationBundle {
  return lang === 'ar' ? AR : EN;
}

export function formatMatchDateTime(iso: string, lang: Language): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-GB', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}
