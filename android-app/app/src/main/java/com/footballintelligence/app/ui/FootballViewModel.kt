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
import com.footballintelligence.app.data.local.SecurePreferencesManager
import com.footballintelligence.app.data.local.StandingEntity
import com.footballintelligence.app.data.remote.EspnFootballApi
import com.footballintelligence.app.data.remote.FootballDataApi
import com.footballintelligence.app.data.repository.FootballRepository
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.engine.EvaluationSummary
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.PredictionOutput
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
    val championSummary: EvaluationSummary = EvaluationSummary("v1.3-dixon-coles-selective", 0, 0.0, 0.0, 0.0),
    val baselineSummary: EvaluationSummary = EvaluationSummary("v1.0-poisson-base", 0, 0.0, 0.0, 0.0),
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
        val syncing = values[3] as Boolean
        val err = values[4] as String?
        val lang = values[5] as String
        val mins = values[6] as Int
        val params = values[7] as ModelParameters
        val exportText = values[8] as String?
        val challengerMsg = values[9] as String?
        val hasKey = values[10] as Boolean
        val backendUrl = values[11] as String

        val engineMatches = matches.map { it.toEngineMatch() }
        val completed = engineMatches.filter { it.status == "completed" }
        val eloMap = StatisticalEngine.computeChronologicalEloMap(completed, params)
        val upcoming = engineMatches
            .filter { it.status == "scheduled" || it.status == "live" }
            .sortedBy { it.kickoffEpochMs }
            .take(30)
        val preds = upcoming.map { StatisticalEngine.predictMatch(it, completed, params, eloMap) }

        val champSummary = StatisticalEngine.evaluateChronological(completed, params)
        val baseSummary = StatisticalEngine.evaluateChronological(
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
            championSummary = champSummary,
            baselineSummary = baseSummary,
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
                .filter { it.status == "completed" }
            val current = championParamsFlow.value
            val currentEval = StatisticalEngine.evaluateChronological(completed, current)
            val candidate = current.copy(
                version = "v1.3-dixon-coles-opt",
                rho = -0.13,
                eloBlendWeight = 0.28
            )
            val candEval = StatisticalEngine.evaluateChronological(completed, candidate)
            if (candEval.matchesEvaluated > 0 &&
                candEval.logLoss < currentEval.logLoss &&
                candEval.brierScore < currentEval.brierScore
            ) {
                prefs.setChampionRho(candidate.rho)
                prefs.setChampionVersion(candidate.version)
                championParamsFlow.value = candidate
                challengerFlow.value = "Promoted ${candidate.version} (LogLoss ${candEval.logLoss})"
            } else {
                challengerFlow.value = "Retained ${current.version} (LogLoss ${currentEval.logLoss})"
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
