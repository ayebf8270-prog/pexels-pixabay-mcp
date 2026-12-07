package com.footballintelligence.app.ui

import android.app.Application
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.footballintelligence.app.data.local.AppNotificationEntity
import com.footballintelligence.app.data.local.FootballDatabase
import com.footballintelligence.app.data.local.MatchEntity
import com.footballintelligence.app.data.local.SavedPredictionEntity
import com.footballintelligence.app.data.local.SecurePreferencesManager
import com.footballintelligence.app.data.local.StandingEntity
import com.footballintelligence.app.data.remote.EspnFootballApi
import com.footballintelligence.app.data.remote.FootballDataApi
import com.footballintelligence.app.data.repository.FootballRepository
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.data.repository.toEngineStanding
import com.footballintelligence.app.engine.EvaluationSummary
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.SplitEvaluationReport
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.workers.MatchSyncWorker
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

data class FootballUiState(
    val isSyncing: Boolean = false,
    val syncError: String? = null,
    val language: String = "en",
    val notifyMinutesBefore: Int = 30,
    val hasFootballDataKey: Boolean = false,
    val backendServerUrl: String = "",
    val matches: List<MatchEntity> = emptyList(),
    val standings: List<StandingEntity> = emptyList(),
    val predictions: List<PredictionOutput> = emptyList(),
    val livePredictions: List<PredictionOutput> = emptyList(),
    val savedPredictions: List<SavedPredictionEntity> = emptyList(),
    val championSummary: EvaluationSummary = EvaluationSummary("v1.4-elo-coupled-dc", 0, 0.0, 0.0, 0.0),
    val baselineSummary: EvaluationSummary = EvaluationSummary("v1.0-poisson-base", 0, 0.0, 0.0, 0.0),
    val splitReport: SplitEvaluationReport? = null,
    val notifications: List<AppNotificationEntity> = emptyList(),
    val lastExportPreview: String? = null,
    val challengerStatus: String? = null,
    val saveStatusMessage: String? = null
)

private data class AnalyticsSnapshot(
    val matches: List<MatchEntity> = emptyList(),
    val predictions: List<PredictionOutput> = emptyList(),
    val livePredictions: List<PredictionOutput> = emptyList(),
    val championSummary: EvaluationSummary = EvaluationSummary("v1.4-elo-coupled-dc", 0, 0.0, 0.0, 0.0),
    val baselineSummary: EvaluationSummary = EvaluationSummary("v1.0-poisson-base", 0, 0.0, 0.0, 0.0),
    val splitReport: SplitEvaluationReport? = null
)

private data class UiControlState(
    val isSyncing: Boolean,
    val syncError: String?,
    val language: String,
    val notifyMinutesBefore: Int,
    val hasFootballDataKey: Boolean,
    val backendServerUrl: String,
    val lastExportPreview: String?,
    val challengerStatus: String?,
    val saveStatusMessage: String?
)

class FootballViewModel(application: Application) : AndroidViewModel(application) {
    private val db = FootballDatabase.getInstance(application)
    private val prefs = SecurePreferencesManager(application)
    private val repo = FootballRepository(
        db.footballDao(),
        EspnFootballApi.create(),
        FootballDataApi.create()
    )

    private var syncJob: Job? = null

    private val syncingFlow = MutableStateFlow(false)
    private val errorFlow = MutableStateFlow<String?>(null)
    private val langFlow = MutableStateFlow("en")
    private val notifyMinsFlow = MutableStateFlow(30)
    private val hasKeyFlow = MutableStateFlow(false)
    private val backendUrlFlow = MutableStateFlow("")
    private val championParamsFlow = MutableStateFlow(ModelParameters())
    private val exportFlow = MutableStateFlow<String?>(null)
    private val challengerFlow = MutableStateFlow<String?>(null)
    private val saveStatusFlow = MutableStateFlow<String?>(null)

    private val matchesFlow = repo.observeMatches().distinctUntilChanged()
    private val standingsFlow = repo.observeStandings().distinctUntilChanged()

    /**
     * Heavy ML / Poisson / Holdout computations run strictly on Dispatchers.Default and are
     * completely decoupled from lightweight UI flag emissions and live match score updates.
     */
    private val analyticsStateFlow: StateFlow<AnalyticsSnapshot> = combine(
        matchesFlow,
        standingsFlow,
        championParamsFlow
    ) { matches, standings, params ->
        Triple(matches, standings, params)
    }
        .conflate()
        .map { (matches, standings, params) -> computeAnalyticsSnapshot(matches, standings, params) }
        .flowOn(Dispatchers.Default)
        .stateIn(
            viewModelScope,
            SharingStarted.WhileSubscribed(5000),
            AnalyticsSnapshot()
        )

    private val controlStateFlow = combine(
        syncingFlow,
        errorFlow,
        langFlow,
        notifyMinsFlow,
        hasKeyFlow,
        backendUrlFlow,
        exportFlow,
        challengerFlow,
        saveStatusFlow
    ) { values ->
        UiControlState(
            isSyncing = values[0] as Boolean,
            syncError = values[1] as String?,
            language = values[2] as String,
            notifyMinutesBefore = values[3] as Int,
            hasFootballDataKey = values[4] as Boolean,
            backendServerUrl = values[5] as String,
            lastExportPreview = values[6] as String?,
            challengerStatus = values[7] as String?,
            saveStatusMessage = values[8] as String?
        )
    }

    private val dbFeedsFlow = combine(
        matchesFlow,
        standingsFlow,
        repo.observeNotifications().distinctUntilChanged(),
        repo.observeSavedPredictions().distinctUntilChanged()
    ) { matches, standings, notifications, savedPredictions ->
        listOf(matches, standings, notifications, savedPredictions)
    }

    val uiState: StateFlow<FootballUiState> = combine(
        analyticsStateFlow,
        dbFeedsFlow,
        controlStateFlow
    ) { analytics, feeds, controls ->
        @Suppress("UNCHECKED_CAST")
        val liveMatches = feeds[0] as List<MatchEntity>
        @Suppress("UNCHECKED_CAST")
        val standings = feeds[1] as List<StandingEntity>
        @Suppress("UNCHECKED_CAST")
        val notifications = feeds[2] as List<AppNotificationEntity>
        @Suppress("UNCHECKED_CAST")
        val savedPredictions = feeds[3] as List<SavedPredictionEntity>

        FootballUiState(
            isSyncing = controls.isSyncing,
            syncError = controls.syncError,
            language = controls.language,
            notifyMinutesBefore = controls.notifyMinutesBefore,
            hasFootballDataKey = controls.hasFootballDataKey,
            backendServerUrl = controls.backendServerUrl,
            matches = liveMatches,
            standings = standings,
            predictions = analytics.predictions,
            livePredictions = analytics.livePredictions,
            savedPredictions = savedPredictions,
            championSummary = analytics.championSummary,
            baselineSummary = analytics.baselineSummary,
            splitReport = analytics.splitReport,
            notifications = notifications,
            lastExportPreview = controls.lastExportPreview,
            challengerStatus = controls.challengerStatus,
            saveStatusMessage = controls.saveStatusMessage
        )
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5000),
        FootballUiState()
    )

    init {
        viewModelScope.launch(Dispatchers.IO) {
            val lang = prefs.getLanguage()
            val mins = prefs.getNotifyMinutesBefore()
            val hasKey = prefs.getFootballDataApiKey().isNotBlank()
            val url = prefs.getBackendServerUrl()
            val storedVersion = prefs.getChampionVersion()
            val params = if (storedVersion.startsWith("v1.3")) {
                val upgraded = ModelParameters()
                prefs.setChampionVersion(upgraded.version)
                prefs.setChampionRho(upgraded.rho)
                upgraded
            } else {
                ModelParameters(version = storedVersion, rho = prefs.getChampionRho())
            }

            langFlow.value = lang
            notifyMinsFlow.value = mins
            hasKeyFlow.value = hasKey
            backendUrlFlow.value = url
            championParamsFlow.value = params

            scheduleBackgroundSync()
            syncNow(forceRestart = false)
        }
    }

    private fun computeAnalyticsSnapshot(
        matches: List<MatchEntity>,
        standings: List<StandingEntity>,
        params: ModelParameters
    ): AnalyticsSnapshot {
        if (matches.isEmpty()) return AnalyticsSnapshot()
        val nowMs = System.currentTimeMillis()
        val engineMatches = matches.map { it.toEngineMatch() }
        val engineStandings = standings.map { it.toEngineStanding() }
        val completed = engineMatches.filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
        val eloMap = StatisticalEngine.computeChronologicalEloMap(completed, params)

        val upcoming = engineMatches
            .filter { StatisticalEngine.isUpcomingConfirmedFixture(it, nowMs) }
            .sortedBy { it.kickoffEpochMs }
            .take(30)
        val preds = StatisticalEngine.predictMatchesBatch(upcoming, completed, params, eloMap, engineStandings)

        val live = engineMatches
            .filter { StatisticalEngine.isConfirmedLiveFixture(it, nowMs) }
            .sortedBy { it.kickoffEpochMs }
            .take(15)
        val liveBase = StatisticalEngine.predictMatchesBatch(live, completed, params, eloMap, engineStandings)
        val livePreds = live.zip(liveBase).map { (liveMatch, prePred) ->
            StatisticalEngine.applyLiveInPlayEstimate(liveMatch, prePred, nowMs)
        }

        val splitReport = StatisticalEngine.evaluateHoldoutSuite(completed, params)
        val champSummary = splitReport.championModel.takeIf { it.matchesEvaluated > 0 }
            ?: StatisticalEngine.evaluateChronological(completed, params)
        val baseSummary = splitReport.poissonBaseline.takeIf { it.matchesEvaluated > 0 }
            ?: StatisticalEngine.evaluateChronological(
                completed,
                ModelParameters(
                    version = "v1.0-poisson-base",
                    rho = 0.0,
                    homeAdvantageElo = 50.0,
                    homeGoalBoost = 1.12,
                    eloBlendWeight = 0.0,
                    timeDecayHalfLifeDays = 3650.0,
                    shrinkagePriorMatches = 4.0,
                    eloLambdaGamma = 0.0,
                    opponentAdjustAlpha = 0.0,
                    venueSplitWeight = 0.0,
                    offseasonEloRetention = 1.0
                )
            )

        return AnalyticsSnapshot(
            matches = matches,
            predictions = preds,
            livePredictions = livePreds,
            championSummary = champSummary,
            baselineSummary = baseSummary,
            splitReport = splitReport
        )
    }

    private fun scheduleBackgroundSync() {
        runCatching {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<MatchSyncWorker>(30, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(getApplication()).enqueueUniquePeriodicWork(
                "football_intelligence_sync",
                ExistingPeriodicWorkPolicy.KEEP,
                req
            )
        }
    }

    fun syncNow(forceRestart: Boolean = false) {
        if (syncJob?.isActive == true && !forceRestart) return
        syncJob?.cancel()
        syncJob = viewModelScope.launch(Dispatchers.IO) {
            syncingFlow.value = true
            errorFlow.value = null
            try {
                val apiKey = prefs.getFootballDataApiKey()
                val res = repo.syncFromSources(apiKey)
                if (res.isFailure) {
                    val cause = res.exceptionOrNull()
                    if (cause is CancellationException) throw cause
                    errorFlow.value = cause?.message ?: "Sync error"
                } else {
                    val summary = res.getOrNull()
                    if (summary?.warningMessage != null) {
                        errorFlow.value = summary.warningMessage
                    }
                    // Auto-snapshot upcoming predictions strictly prior to kickoff (immutable insert-if-absent)
                    val nowMs = System.currentTimeMillis()
                    val matches = db.footballDao().getAllMatchesSnapshot().map { it.toEngineMatch() }
                    val engineStandings = standingsFlow.first().map { it.toEngineStanding() }
                    val completed = matches.filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
                    val params = championParamsFlow.value
                    val upcomingTargets = matches
                        .filter { StatisticalEngine.isUpcomingConfirmedFixture(it, nowMs) }
                        .sortedBy { it.kickoffEpochMs }
                        .take(25)
                    val predictions = withContext(Dispatchers.Default) {
                        StatisticalEngine.predictMatchesBatch(upcomingTargets, completed, params, null, engineStandings)
                    }
                    predictions.forEach { pred ->
                        repo.savePrediction(pred, nowMs)
                    }
                }
            } catch (ce: CancellationException) {
                throw ce
            } catch (t: Throwable) {
                errorFlow.value = t.message ?: "Unexpected sync failure"
            } finally {
                syncingFlow.value = false
            }
        }
    }

    fun setLanguage(lang: String) {
        langFlow.value = lang
        viewModelScope.launch(Dispatchers.IO) {
            prefs.setLanguage(lang)
        }
        val locales = LocaleListCompat.forLanguageTags(lang)
        AppCompatDelegate.setApplicationLocales(locales)
    }

    fun setNotifyMinutes(mins: Int) {
        notifyMinsFlow.value = mins
        viewModelScope.launch(Dispatchers.IO) {
            prefs.setNotifyMinutesBefore(mins)
        }
    }

    fun saveApiConfig(fdApiKeyInput: String, backendUrlInput: String) {
        val cleanFdKey = fdApiKeyInput.trim()
        val cleanUrl = backendUrlInput.trim()
        viewModelScope.launch(Dispatchers.IO) {
            if (cleanFdKey.isNotEmpty()) {
                prefs.setFootballDataApiKey(cleanFdKey)
            }
            if (cleanUrl.isNotEmpty()) {
                prefs.setBackendServerUrl(cleanUrl)
            }
            val configured = prefs.getFootballDataApiKey().isNotBlank()
            hasKeyFlow.value = configured
            backendUrlFlow.value = prefs.getBackendServerUrl()
            saveStatusFlow.value = if (langFlow.value == "ar") {
                "تم حفظ الإعدادات مشفرةً؛ جارٍ التحديث في الخلفية..."
            } else {
                "Encrypted keys saved; syncing sources..."
            }
            syncNow(forceRestart = true)
        }
    }

    fun clearFootballDataKey() {
        viewModelScope.launch(Dispatchers.IO) {
            prefs.clearFootballDataApiKey()
            hasKeyFlow.value = prefs.getFootballDataApiKey().isNotBlank()
            saveStatusFlow.value = if (langFlow.value == "ar") {
                "تم مسح مفتاح Football-Data؛ سيتم الاعتماد على مصدر ESPN العام."
            } else {
                "Football-Data key cleared; using ESPN public feed."
            }
            syncNow(forceRestart = true)
        }
    }

    fun savePrediction(pred: PredictionOutput) {
        viewModelScope.launch(Dispatchers.IO) {
            val saved = repo.savePrediction(pred)
            saveStatusFlow.value = if (saved) {
                if (langFlow.value == "ar") "تم تثبيت التوقع قبل الانطلاق" else "Locked pre-kickoff prediction"
            } else {
                if (langFlow.value == "ar") "التوقع محفوظ مسبقاً أو بدأت المباراة" else "Prediction already locked or match started"
            }
        }
    }

    fun runChallengerEvaluation() {
        viewModelScope.launch(Dispatchers.Default) {
            challengerFlow.value = if (langFlow.value == "ar") "جارٍ تقييم الاختبار المعزول..." else "Running strict holdout audit..."
            val completed = db.footballDao().getAllMatchesSnapshot()
                .map { it.toEngineMatch() }
                .filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
                .sortedBy { it.kickoffEpochMs }
            if (completed.size < 30) {
                challengerFlow.value = "Need at least 30 verified matches for strict Train/Val/Test check."
                return@launch
            }
            val current = championParamsFlow.value
            val currentSplit = StatisticalEngine.evaluateHoldoutSuite(completed, current)
            val candidate = current.copy(
                version = "v1.4-elo-coupled-opt",
                rho = -0.12,
                eloBlendWeight = 0.48,
                eloLambdaGamma = 0.38
            )
            val candSplit = StatisticalEngine.evaluateHoldoutSuite(completed, candidate)
            if (candSplit.championModel.matchesEvaluated > 0 &&
                candSplit.championModel.logLoss < currentSplit.championModel.logLoss &&
                candSplit.championModel.brierScore < currentSplit.championModel.brierScore
            ) {
                prefs.setChampionRho(candidate.rho)
                prefs.setChampionVersion(candidate.version)
                championParamsFlow.value = candidate
                challengerFlow.value = "Promoted ${candidate.version} (Test LogLoss ${candSplit.championModel.logLoss})"
            } else {
                challengerFlow.value = "Retained ${current.version} (Test LogLoss ${currentSplit.championModel.logLoss})"
            }
        }
    }

    fun exportBackup() {
        viewModelScope.launch(Dispatchers.IO) {
            val json = repo.exportBackupJson()
            exportFlow.value = "Exported ${json.length} chars JSON backup cleanly."
        }
    }
}
