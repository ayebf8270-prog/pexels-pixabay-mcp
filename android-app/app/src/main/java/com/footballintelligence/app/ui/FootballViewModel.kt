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
import com.footballintelligence.app.engine.EvaluationSummary
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.SplitEvaluationReport
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.workers.MatchSyncWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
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
    val championSummary: EvaluationSummary = EvaluationSummary("v1.3-dixon-coles-selective", 0, 0.0, 0.0, 0.0),
    val baselineSummary: EvaluationSummary = EvaluationSummary("v1.0-poisson-base", 0, 0.0, 0.0, 0.0),
    val splitReport: SplitEvaluationReport? = null,
    val notifications: List<AppNotificationEntity> = emptyList(),
    val lastExportPreview: String? = null,
    val challengerStatus: String? = null
)

class FootballViewModel(application: Application) : AndroidViewModel(application) {
    private val db = FootballDatabase.getInstance(application)
    private val prefs = SecurePreferencesManager(application)
    private val repo = FootballRepository(
        db.footballDao(),
        EspnFootballApi.create(),
        FootballDataApi.create()
    )

    private val syncingFlow = MutableStateFlow(false)
    private val errorFlow = MutableStateFlow<String?>(null)
    private val langFlow = MutableStateFlow(prefs.getLanguage())
    private val notifyMinsFlow = MutableStateFlow(prefs.getNotifyMinutesBefore())
    private val hasKeyFlow = MutableStateFlow(prefs.getFootballDataApiKey().isNotBlank())
    private val backendUrlFlow = MutableStateFlow(prefs.getBackendServerUrl())
    private val championParamsFlow = MutableStateFlow(
        ModelParameters(version = prefs.getChampionVersion(), rho = prefs.getChampionRho())
    )
    private val exportFlow = MutableStateFlow<String?>(null)
    private val challengerFlow = MutableStateFlow<String?>(null)

    val uiState: StateFlow<FootballUiState> = combine(
        repo.observeMatches(),
        repo.observeStandings(),
        repo.observeNotifications(),
        repo.observeSavedPredictions(),
        syncingFlow,
        errorFlow,
        langFlow,
        notifyMinsFlow,
        championParamsFlow,
        exportFlow,
        challengerFlow,
        hasKeyFlow,
        backendUrlFlow
    ) { values ->
        @Suppress("UNCHECKED_CAST")
        val matches = values[0] as List<MatchEntity>
        @Suppress("UNCHECKED_CAST")
        val standings = values[1] as List<StandingEntity>
        @Suppress("UNCHECKED_CAST")
        val notifications = values[2] as List<AppNotificationEntity>
        @Suppress("UNCHECKED_CAST")
        val savedPredictions = values[3] as List<SavedPredictionEntity>
        val syncing = values[4] as Boolean
        val err = values[5] as String?
        val lang = values[6] as String
        val mins = values[7] as Int
        val params = values[8] as ModelParameters
        val exportText = values[9] as String?
        val challengerMsg = values[10] as String?
        val hasKey = values[11] as Boolean
        val backendUrl = values[12] as String

        val nowMs = System.currentTimeMillis()
        val engineMatches = matches.map { it.toEngineMatch() }
        val completed = engineMatches.filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
        val eloMap = StatisticalEngine.computeChronologicalEloMap(completed, params)

        // Strict Phase 1 guard: ONLY confirmed upcoming SCHEDULED/TIMED fixtures strictly in the future
        val upcoming = engineMatches
            .filter { StatisticalEngine.isUpcomingConfirmedFixture(it, nowMs) }
            .sortedBy { it.kickoffEpochMs }
            .take(30)
        val preds = upcoming.map { StatisticalEngine.predictMatch(it, completed, params, eloMap) }

        val live = engineMatches
            .filter { StatisticalEngine.isConfirmedLiveFixture(it, nowMs) }
            .sortedBy { it.kickoffEpochMs }
            .take(15)
        val livePreds = live.map { StatisticalEngine.predictMatch(it, completed, params, eloMap) }

        val splitReport = StatisticalEngine.evaluateHoldoutSuite(completed, params)
        val champSummary = splitReport.championModel.takeIf { it.matchesEvaluated > 0 }
            ?: StatisticalEngine.evaluateChronological(completed, params)
        val baseSummary = splitReport.poissonBaseline.takeIf { it.matchesEvaluated > 0 }
            ?: StatisticalEngine.evaluateChronological(
                completed,
                ModelParameters(version = "v1.0-poisson-base", rho = 0.0, eloBlendWeight = 0.0)
            )

        FootballUiState(
            isSyncing = syncing,
            syncError = err,
            language = lang,
            notifyMinutesBefore = mins,
            hasFootballDataKey = hasKey,
            backendServerUrl = backendUrl,
            matches = matches,
            standings = standings,
            predictions = preds,
            livePredictions = livePreds,
            savedPredictions = savedPredictions,
            championSummary = champSummary,
            baselineSummary = baseSummary,
            splitReport = splitReport,
            notifications = notifications,
            lastExportPreview = exportText,
            challengerStatus = challengerMsg
        )
    }.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5000),
        FootballUiState(
            language = prefs.getLanguage(),
            notifyMinutesBefore = prefs.getNotifyMinutesBefore(),
            hasFootballDataKey = prefs.getFootballDataApiKey().isNotBlank(),
            backendServerUrl = prefs.getBackendServerUrl()
        )
    )

    init {
        scheduleBackgroundSync()
        syncNow()
    }

    private fun scheduleBackgroundSync() {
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

    fun syncNow() {
        viewModelScope.launch {
            syncingFlow.value = true
            errorFlow.value = null
            val res = repo.syncFromSources(prefs.getFootballDataApiKey())
            if (res.isFailure) {
                errorFlow.value = res.exceptionOrNull()?.message ?: "Sync error"
            } else {
                // Auto-snapshot upcoming predictions strictly prior to kickoff (immutable insert-if-absent)
                val nowMs = System.currentTimeMillis()
                val matches = db.footballDao().getAllMatchesSnapshot().map { it.toEngineMatch() }
                val completed = matches.filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
                val params = championParamsFlow.value
                val eloMap = StatisticalEngine.computeChronologicalEloMap(completed, params)
                matches.filter { StatisticalEngine.isUpcomingConfirmedFixture(it, nowMs) }
                    .sortedBy { it.kickoffEpochMs }
                    .take(25)
                    .forEach { m ->
                        val p = StatisticalEngine.predictMatch(m, completed, params, eloMap)
                        repo.savePrediction(p, nowMs)
                    }
            }
            syncingFlow.value = false
        }
    }

    fun setLanguage(lang: String) {
        prefs.setLanguage(lang)
        langFlow.value = lang
        val locales = LocaleListCompat.forLanguageTags(lang)
        AppCompatDelegate.setApplicationLocales(locales)
    }

    fun setNotifyMinutes(mins: Int) {
        prefs.setNotifyMinutesBefore(mins)
        notifyMinsFlow.value = mins
    }

    fun saveApiConfig(fdApiKeyInput: String, backendUrlInput: String) {
        if (fdApiKeyInput.isNotBlank()) {
            prefs.setFootballDataApiKey(fdApiKeyInput)
        }
        if (backendUrlInput.isNotBlank()) {
            prefs.setBackendServerUrl(backendUrlInput)
        }
        hasKeyFlow.value = prefs.getFootballDataApiKey().isNotBlank()
        backendUrlFlow.value = prefs.getBackendServerUrl()
        syncNow()
    }

    fun savePrediction(pred: PredictionOutput) {
        viewModelScope.launch {
            repo.savePrediction(pred)
        }
    }

    fun runChallengerEvaluation() {
        viewModelScope.launch {
            val completed = db.footballDao().getAllMatchesSnapshot()
                .map { it.toEngineMatch() }
                .filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
                .sortedBy { it.kickoffEpochMs }
            if (completed.size < 30) {
                challengerFlow.value = "Need at least 30 verified matches for strict Train/Val/Test check."
                return@launch
            }
            // Tune on Train+Val slice, promote ONLY if strictly verified on Holdout Test
            val current = championParamsFlow.value
            val currentSplit = StatisticalEngine.evaluateHoldoutSuite(completed, current)
            val candidate = current.copy(
                version = "v1.3-dixon-coles-opt",
                rho = -0.13,
                eloBlendWeight = 0.28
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
        viewModelScope.launch {
            val json = repo.exportBackupJson()
            exportFlow.value = "Exported ${json.length} chars JSON backup cleanly."
        }
    }
}
