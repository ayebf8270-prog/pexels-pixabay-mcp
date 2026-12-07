package com.footballintelligence.app

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Analytics
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SportsSoccer
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.engine.CanonicalFixtureStatus
import com.footballintelligence.app.engine.MostLikelyOutcome
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.ui.FootballUiState
import com.footballintelligence.app.ui.FootballViewModel
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val darkColors = darkColorScheme(
            primary = Color(0xFF10B981),
            background = Color(0xFF0F172A),
            surface = Color(0xFF1E293B),
            onPrimary = Color.White,
            onBackground = Color(0xFFF1F5F9),
            onSurface = Color(0xFFF1F5F9)
        )
        setContent {
            MaterialTheme(colorScheme = darkColors) {
                val vm: FootballViewModel = viewModel()
                val state by vm.uiState.collectAsState()
                val direction = if (state.language == "ar") LayoutDirection.Rtl else LayoutDirection.Ltr
                CompositionLocalProvider(LocalLayoutDirection provides direction) {
                    FootballIntelligenceApp(state = state, vm = vm)
                }
            }
        }
    }
}

private fun formatLeagueLabel(leagueId: String, isArabic: Boolean): String = when (leagueId) {
    "eng.1" -> if (isArabic) "الدوري الإنجليزي" else "Premier League"
    "esp.1" -> if (isArabic) "الدوري الإسباني" else "La Liga"
    "ita.1" -> if (isArabic) "الدوري الإيطالي" else "Serie A"
    "ger.1" -> if (isArabic) "الدوري الألماني" else "Bundesliga"
    "fra.1" -> if (isArabic) "الدوري الفرنسي" else "Ligue 1"
    "uefa.champions" -> if (isArabic) "دوري أبطال أوروبا" else "Champions League"
    else -> leagueId
}

private fun formatLocalKickoff(epochMs: Long): String = runCatching {
    Instant.ofEpochMilli(epochMs)
        .atZone(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("MMM dd · HH:mm", Locale.US))
}.getOrDefault("—")

@Composable
private fun formatCanonicalStatusLabel(status: CanonicalFixtureStatus): String = when (status) {
    CanonicalFixtureStatus.SCHEDULED -> stringResource(R.string.upcoming_fixtures)
    CanonicalFixtureStatus.TIMED -> stringResource(R.string.timed_status)
    CanonicalFixtureStatus.LIVE -> stringResource(R.string.live_matches)
    CanonicalFixtureStatus.FINISHED -> stringResource(R.string.completed_matches)
    CanonicalFixtureStatus.POSTPONED -> stringResource(R.string.postponed_status)
    CanonicalFixtureStatus.CANCELLED -> stringResource(R.string.cancelled_status)
    CanonicalFixtureStatus.ABANDONED -> stringResource(R.string.abandoned_status)
    CanonicalFixtureStatus.UNKNOWN -> stringResource(R.string.unknown_status)
}

@Composable
private fun formatMostLikelyLabel(outcome: MostLikelyOutcome, homeName: String, awayName: String, isArabic: Boolean): String {
    return when (outcome) {
        MostLikelyOutcome.DRAW -> if (isArabic) "تعادل (DRAW)" else "DRAW (X)"
        MostLikelyOutcome.HOME_WIN -> if (isArabic) "فوز $homeName" else "$homeName Win"
        MostLikelyOutcome.AWAY_WIN -> if (isArabic) "فوز $awayName" else "$awayName Win"
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FootballIntelligenceApp(state: FootballUiState, vm: FootballViewModel) {
    var selectedTab by remember { mutableIntStateOf(0) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name), fontWeight = FontWeight.Bold) },
                actions = {
                    IconButton(onClick = { vm.syncNow(forceRestart = true) }, enabled = !state.isSyncing) {
                        if (state.isSyncing) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(20.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.primary
                            )
                        } else {
                            Icon(Icons.Default.Refresh, contentDescription = stringResource(R.string.sync_data))
                        }
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.Default.Home, null) },
                    label = { Text(stringResource(R.string.nav_dashboard), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Default.SportsSoccer, null) },
                    label = { Text(stringResource(R.string.nav_matches), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Default.TrendingUp, null) },
                    label = { Text(stringResource(R.string.nav_predictions), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    icon = { Icon(Icons.Default.Analytics, null) },
                    label = { Text(stringResource(R.string.nav_analytics), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == 4,
                    onClick = { selectedTab = 4 },
                    icon = { Icon(Icons.Default.Settings, null) },
                    label = { Text(stringResource(R.string.nav_settings), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp, vertical = 12.dp)
        ) {
            if (state.isSyncing) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                    color = MaterialTheme.colorScheme.primary
                )
            }
            if (state.syncError != null) {
                Text(
                    text = state.syncError,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
            }

            when (selectedTab) {
                0 -> DashboardTab(state, vm)
                1 -> MatchesTab(state)
                2 -> PredictionsTab(state, vm)
                3 -> AnalyticsTab(state, vm)
                4 -> SettingsTab(state, vm)
            }
        }
    }
}

@Composable
private fun DashboardTab(state: FootballUiState, vm: FootballViewModel) {
    val isArabic = state.language == "ar"
    val completedCount = remember(state.matches) {
        state.matches.count { StatisticalEngine.isCompletedVerifiedFixture(it.toEngineMatch()) }
    }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                KpiCard(
                    label = stringResource(R.string.log_loss),
                    value = String.format(Locale.US, "%.4f", state.championSummary.logLoss),
                    modifier = Modifier.weight(1f)
                )
                KpiCard(
                    label = stringResource(R.string.accuracy),
                    value = "${(state.championSummary.accuracy * 100).roundToInt()}%",
                    modifier = Modifier.weight(1f)
                )
                KpiCard(
                    label = stringResource(R.string.matches_tracked),
                    value = completedCount.toString(),
                    modifier = Modifier.weight(1f)
                )
            }
        }
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Button(
                    onClick = { vm.syncNow(forceRestart = true) },
                    enabled = !state.isSyncing,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = Color(0xFF06281E),
                        disabledContainerColor = Color(0xFF1E293B),
                        disabledContentColor = Color(0xFFCBD5E1)
                    )
                ) {
                    if (state.isSyncing) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(16.dp),
                            strokeWidth = 2.dp,
                            color = Color(0xFF10B981)
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text(
                        text = if (state.isSyncing) stringResource(R.string.syncing) else stringResource(R.string.sync_data),
                        fontWeight = FontWeight.SemiBold
                    )
                }
                Text(
                    text = "${state.championSummary.modelVersion}",
                    style = MaterialTheme.typography.labelSmall,
                    color = Color(0xFF94A3B8)
                )
            }
        }
            if (state.livePredictions.isNotEmpty()) {
            item {
                Text(
                    text = stringResource(R.string.live_matches),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = Color(0xFFEF4444)
                )
            }
            items(state.livePredictions, key = { "live-${it.matchId}" }) { livePred ->
                PredictionCard(livePred, isArabic)
            }
        }
        item {
            Text(
                text = stringResource(R.string.upcoming_fixtures),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
        }
        if (state.predictions.isEmpty()) {
            item {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Text(
                        text = stringResource(if (state.isSyncing) R.string.sync_empty_loading else R.string.sync_empty_done),
                        modifier = Modifier.padding(16.dp),
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF94A3B8)
                    )
                }
            }
        } else {
            items(state.predictions.take(12), key = { it.matchId }) { pred ->
                PredictionCard(pred, isArabic)
            }
        }
    }
}

@Composable
private fun MatchesTab(state: FootballUiState) {
    val isArabic = state.language == "ar"
    var filter by remember { mutableStateOf("UPCOMING") }
    val nowMs = remember(state.matches) { System.currentTimeMillis() }
    val filtered = remember(state.matches, filter, nowMs) {
        when (filter) {
            "LIVE" -> state.matches.filter { StatisticalEngine.isConfirmedLiveFixture(it.toEngineMatch(), nowMs) }
            "FINISHED" -> state.matches.filter { StatisticalEngine.isCompletedVerifiedFixture(it.toEngineMatch()) }
                .sortedByDescending { it.kickoffEpochMs }
            "EXCEPTIONS" -> state.matches.filter {
                val st = StatisticalEngine.validateFixtureStatus(it.toEngineMatch(), nowMs)
                st == CanonicalFixtureStatus.POSTPONED ||
                    st == CanonicalFixtureStatus.CANCELLED ||
                    st == CanonicalFixtureStatus.ABANDONED ||
                    st == CanonicalFixtureStatus.UNKNOWN
            }
            else -> state.matches.filter { StatisticalEngine.isUpcomingConfirmedFixture(it.toEngineMatch(), nowMs) }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            FilterChip(selected = filter == "UPCOMING", onClick = { filter = "UPCOMING" }, label = { Text(stringResource(R.string.upcoming_fixtures), maxLines = 1, softWrap = false) })
            FilterChip(selected = filter == "LIVE", onClick = { filter = "LIVE" }, label = { Text(stringResource(R.string.live_matches), maxLines = 1, softWrap = false) })
            FilterChip(selected = filter == "FINISHED", onClick = { filter = "FINISHED" }, label = { Text(stringResource(R.string.completed_matches), maxLines = 1, softWrap = false) })
            FilterChip(selected = filter == "EXCEPTIONS", onClick = { filter = "EXCEPTIONS" }, label = { Text(stringResource(R.string.exceptions_filter), maxLines = 1, softWrap = false) })
        }

        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(filtered.take(60), key = { it.id }) { m ->
                val canonical = remember(m.id, m.status, m.authoritativeStatus, m.homeScore, m.awayScore, nowMs) {
                    StatisticalEngine.validateFixtureStatus(m.toEngineMatch(), nowMs)
                }
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text("${m.homeTeamName} vs ${m.awayTeamName}", fontWeight = FontWeight.SemiBold)
                            }
                            Text(
                                text = "${formatLeagueLabel(m.leagueId, isArabic)} · ${formatCanonicalStatusLabel(canonical)} · ${formatLocalKickoff(m.kickoffEpochMs)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF94A3B8)
                            )
                        }
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = if (m.homeScore != null && m.awayScore != null) "${m.homeScore} - ${m.awayScore}" else "—",
                                    fontWeight = FontWeight.Bold
                                )
                                if (m.homeHalfScore != null && m.awayHalfScore != null) {
                                    Text(
                                        text = "HT ${m.homeHalfScore}-${m.awayHalfScore}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color(0xFF94A3B8)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PredictionsTab(state: FootballUiState, vm: FootballViewModel) {
    val isArabic = state.language == "ar"
    val active = state.predictions.firstOrNull()
    var homeOdds by remember { mutableStateOf("2.10") }
    var drawOdds by remember { mutableStateOf("3.40") }
    var awayOdds by remember { mutableStateOf("3.50") }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (active != null) {
            item {
                PredictionCard(active, isArabic)
                Spacer(Modifier.height(8.dp))
                val edge = StatisticalEngine.analyzeOddsEdge(
                    active,
                    homeOdds.toDoubleOrNull() ?: 2.1,
                    drawOdds.toDoubleOrNull() ?: 3.4,
                    awayOdds.toDoubleOrNull() ?: 3.5
                )
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(stringResource(R.string.odds_analyzer), fontWeight = FontWeight.Bold)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = homeOdds,
                                onValueChange = { homeOdds = it },
                                label = { Text(stringResource(R.string.home_win)) },
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = drawOdds,
                                onValueChange = { drawOdds = it },
                                label = { Text(stringResource(R.string.draw)) },
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = awayOdds,
                                onValueChange = { awayOdds = it },
                                label = { Text(stringResource(R.string.away_win)) },
                                modifier = Modifier.weight(1f)
                            )
                        }
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("Overround: ${edge.overroundPct}% · Best: ${edge.bestSide} (${edge.bestEdgePct}%)")
                                if (edge.quarterKellyPct > 0.0) {
                                    Text(
                                        text = "1/4 Kelly Stake Index: ${edge.quarterKellyPct}%",
                                        color = Color(0xFF10B981),
                                        style = MaterialTheme.typography.labelMedium
                                    )
                                }
                            }
                        }
                        Button(onClick = { vm.savePrediction(active) }) {
                            Text(stringResource(R.string.tracker_section))
                        }
                    }
                }
            }
        }
        items(state.predictions.drop(1).take(15), key = { it.matchId }) { p ->
            PredictionCard(p, isArabic)
        }
    }
}

@Composable
private fun AnalyticsTab(state: FootballUiState, vm: FootballViewModel) {
    val split = state.splitReport
    val settled = remember(state.savedPredictions) {
        state.savedPredictions.filter { it.outcomeStatus == "SETTLED" }
    }
    val settledHits = remember(settled) {
        settled.count { it.isCorrect == true }
    }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(state.championSummary.modelVersion, fontWeight = FontWeight.Bold)
                        if (split != null && split.testCount > 0) {
                            Text(
                                text = "Strict Split: Train ${split.trainCount} -> Val ${split.valCount} -> Holdout Test ${split.testCount}",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF38BDF8)
                            )
                        }
                        Text("Test Acc: ${(state.championSummary.accuracy * 100).roundToInt()}% · Macro F1: ${state.championSummary.macroF1}")
                        Text("Log Loss: ${state.championSummary.logLoss} · Brier: ${state.championSummary.brierScore} · ECE: ${state.championSummary.calibrationError}")
                        HorizontalDivider(Modifier.padding(vertical = 4.dp))
                        if (split != null && split.testCount > 0) {
                            Text("Majority Baseline: Acc ${(split.majorityBaseline.accuracy * 100).roundToInt()}% · Loss ${split.majorityBaseline.logLoss}", style = MaterialTheme.typography.bodySmall)
                            Text("Empirical Freq Baseline: Acc ${(split.historicalBaseline.accuracy * 100).roundToInt()}% · Loss ${split.historicalBaseline.logLoss}", style = MaterialTheme.typography.bodySmall)
                            Text("Poisson Base: Acc ${(split.poissonBaseline.accuracy * 100).roundToInt()}% · Loss ${split.poissonBaseline.logLoss}", style = MaterialTheme.typography.bodySmall)
                        } else {
                            Text("${state.baselineSummary.modelVersion}: LogLoss ${state.baselineSummary.logLoss}")
                        }
                    }
                }
            }
        }
        item {
            val matrix = state.championSummary.confusionMatrix
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(stringResource(R.string.confusion_matrix_title), fontWeight = FontWeight.Bold)
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Actual H -> [H:${matrix[0][0]}, D:${matrix[0][1]}, A:${matrix[0][2]}]", style = MaterialTheme.typography.bodySmall)
                            Text("Actual D -> [H:${matrix[1][0]}, D:${matrix[1][1]}, A:${matrix[1][2]}]", style = MaterialTheme.typography.bodySmall)
                            Text("Actual A -> [H:${matrix[2][0]}, D:${matrix[2][1]}, A:${matrix[2][2]}]", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
        }
        item {
            Button(onClick = { vm.runChallengerEvaluation() }) {
                Text(stringResource(R.string.run_challenger))
            }
            state.challengerStatus?.let {
                Spacer(Modifier.height(6.dp))
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
        }
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(stringResource(R.string.tracker_section), fontWeight = FontWeight.Bold)
                    Text(
                        text = "Tracked: ${state.savedPredictions.size} · Settled: ${settled.size} · Hits: $settledHits",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFF34D399)
                    )
                }
            }
        }
        items(state.savedPredictions.take(15), key = { "saved-${it.matchId}" }) { rec ->
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("${rec.homeTeamName} vs ${rec.awayTeamName}", fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "${rec.mostLikelyOutcome} · 1/X/2: ${(rec.homeWinProb * 100).roundToInt()}/${(rec.drawProb * 100).roundToInt()}/${(rec.awayWinProb * 100).roundToInt()}%",
                            style = MaterialTheme.typography.bodySmall
                        )
                        val resultLine = if (rec.outcomeStatus == "SETTLED") {
                            "Result ${rec.actualHomeScore}-${rec.actualAwayScore} (${rec.actualOutcome}) · Hit=${rec.isCorrect} · Loss=${rec.logLoss}"
                        } else {
                            "Status: ${rec.outcomeStatus} · Locked pre-kickoff"
                        }
                        Text(
                            text = resultLine,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (rec.isCorrect == true) Color(0xFF34D399) else Color(0xFF94A3B8)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsTab(state: FootballUiState, vm: FootballViewModel) {
    var fdKeyInput by remember { mutableStateOf("") }
    var serverUrlInput by remember(state.backendServerUrl) { mutableStateOf(state.backendServerUrl) }

    Column(
        modifier = Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(stringResource(R.string.language_setting), fontWeight = FontWeight.Bold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.language == "en") {
                Button(onClick = { vm.setLanguage("en") }) {
                    Text(stringResource(R.string.lang_english))
                }
            } else {
                OutlinedButton(onClick = { vm.setLanguage("en") }) {
                    Text(stringResource(R.string.lang_english))
                }
            }
            if (state.language == "ar") {
                Button(onClick = { vm.setLanguage("ar") }) {
                    Text(stringResource(R.string.lang_arabic))
                }
            } else {
                OutlinedButton(onClick = { vm.setLanguage("ar") }) {
                    Text(stringResource(R.string.lang_arabic))
                }
            }
        }
        Text("${stringResource(R.string.notify_timing)}: ${state.notifyMinutesBefore} ${stringResource(R.string.minutes_before)}")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(15, 30, 60).forEach { mins ->
                if (state.notifyMinutesBefore == mins) {
                    Button(onClick = { vm.setNotifyMinutes(mins) }) {
                        Text("${mins}m")
                    }
                } else {
                    OutlinedButton(onClick = { vm.setNotifyMinutes(mins) }) {
                        Text("${mins}m")
                    }
                }
            }
        }

        HorizontalDivider()
        Text(stringResource(R.string.api_keys_section), fontWeight = FontWeight.Bold)
        Text(
            text = stringResource(
                if (state.hasFootballDataKey) R.string.fd_key_configured else R.string.fd_key_not_set
            ),
            style = MaterialTheme.typography.bodySmall,
            color = if (state.hasFootballDataKey) Color(0xFF10B981) else Color(0xFFF59E0B)
        )
        OutlinedTextField(
            value = fdKeyInput,
            onValueChange = { fdKeyInput = it },
            label = { Text(stringResource(R.string.fd_key_label)) },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = serverUrlInput,
            onValueChange = { serverUrlInput = it },
            label = { Text("Server URL") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(
                onClick = {
                    val keyToSave = fdKeyInput
                    val urlToSave = serverUrlInput
                    fdKeyInput = ""
                    vm.saveApiConfig(keyToSave, urlToSave)
                }
            ) {
                Text(stringResource(R.string.save_keys_btn))
            }
            if (state.hasFootballDataKey) {
                OutlinedButton(onClick = { vm.clearFootballDataKey() }) {
                    Text(stringResource(R.string.clear_key_btn))
                }
            }
        }
        state.saveStatusMessage?.let {
            Text(
                text = it,
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFF34D399)
            )
        }

        HorizontalDivider()
        Button(onClick = { vm.exportBackup() }) {
            Text(stringResource(R.string.export_json))
        }
        state.lastExportPreview?.let {
            Text(it, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
private fun KpiCard(label: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier = modifier, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.padding(12.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun ProbCell(label: String, value: String, highlight: Boolean = false, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(if (highlight) Color(0xFF064E3B) else Color(0xFF0F172A))
            .padding(vertical = 6.dp, horizontal = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
            color = if (highlight) Color(0xFF34D399) else Color(0xFFF1F5F9)
        )
    }
}

@Composable
private fun PredictionCard(pred: PredictionOutput, isArabic: Boolean = false) {
    val p1 = (pred.homeWinProb * 100).roundToInt()
    val px = (pred.drawProb * 100).roundToInt()
    val p2 = (pred.awayWinProb * 100).roundToInt()

    val dc1X = ((pred.homeWinProb + pred.drawProb) * 100).roundToInt()
    val dcX2 = ((pred.awayWinProb + pred.drawProb) * 100).roundToInt()
    val dc12 = ((pred.homeWinProb + pred.awayWinProb) * 100).roundToInt()
    val dnbDenom = max(0.01, pred.homeWinProb + pred.awayWinProb)
    val dnbH = ((pred.homeWinProb / dnbDenom) * 100).roundToInt()
    val dnbA = ((pred.awayWinProb / dnbDenom) * 100).roundToInt()

    val topScore = pred.topScorelines.firstOrNull()
    val qualityText = when (pred.dataQuality) {
        "high" -> if (isArabic) "بيانات عالية" else "High sample"
        "moderate" -> if (isArabic) "بيانات متوسطة" else "Moderate sample"
        else -> if (isArabic) "عينة محدودة" else "Limited sample"
    }
    val qualityColor = when (pred.dataQuality) {
        "high" -> Color(0xFF34D399)
        "moderate" -> Color(0xFF38BDF8)
        else -> Color(0xFFF59E0B)
    }

    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                val statusText = if (pred.isLiveAdjusted && pred.liveHomeScore != null && pred.liveAwayScore != null) {
                    val clockLabel = if (pred.livePeriod == "HT") "HT" else "${pred.liveMinute ?: 1}'"
                    "${formatLeagueLabel(pred.leagueId, isArabic)} · LIVE $clockLabel (${pred.liveHomeScore}-${pred.liveAwayScore})"
                } else {
                    "${formatLeagueLabel(pred.leagueId, isArabic)} · ${formatCanonicalStatusLabel(pred.fixtureStatus)}"
                }
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = if (pred.isLiveAdjusted) FontWeight.Bold else FontWeight.Normal,
                    color = if (pred.fixtureStatus == CanonicalFixtureStatus.LIVE) Color(0xFFEF4444) else Color(0xFF94A3B8)
                )
                Text(
                    text = "$qualityText · ${pred.confidenceLabel.uppercase()}",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = qualityColor
                )
            }

            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val matchHeader = if (pred.isLiveAdjusted && pred.liveHomeScore != null && pred.liveAwayScore != null) {
                        "${pred.homeTeamName} ${pred.liveHomeScore} - ${pred.liveAwayScore} ${pred.awayTeamName}"
                    } else {
                        "${pred.homeTeamName} vs ${pred.awayTeamName} (${formatLocalKickoff(pred.kickoffEpochMs)})"
                    }
                    Text(
                        text = matchHeader,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )

                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ProbCell("1 (Home)", "$p1%", highlight = pred.mostLikelyOutcome == MostLikelyOutcome.HOME_WIN, modifier = Modifier.weight(1f))
                        ProbCell("X (Draw)", "$px%", highlight = pred.mostLikelyOutcome == MostLikelyOutcome.DRAW, modifier = Modifier.weight(1f))
                        ProbCell("2 (Away)", "$p2%", highlight = pred.mostLikelyOutcome == MostLikelyOutcome.AWAY_WIN, modifier = Modifier.weight(1f))
                    }

                    Text(
                        text = "${stringResource(R.string.most_likely_label)}: ${formatMostLikelyLabel(pred.mostLikelyOutcome, pred.homeTeamName, pred.awayTeamName, isArabic)} (${(pred.mostLikelyProb * 100).roundToInt()}%) · ${pred.modelVersion}",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF34D399)
                    )

                    val xgLabel = if (pred.isLiveAdjusted) "Rem xG" else "xG"
                    Text(
                        text = "$xgLabel ${pred.expectedHomeGoals} - ${pred.expectedAwayGoals} · BTTS ${(pred.bttsProb * 100).roundToInt()}% · O2.5 ${(pred.over25Prob * 100).roundToInt()}% · Elo ${pred.homeElo}/${pred.awayElo}",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFFCBD5E1)
                    )
                    if (pred.isLiveAdjusted && pred.preMatchHomeProb != null && pred.preMatchDrawProb != null && pred.preMatchAwayProb != null) {
                        val pre1 = (pred.preMatchHomeProb * 100).roundToInt()
                        val preX = (pred.preMatchDrawProb * 100).roundToInt()
                        val pre2 = (pred.preMatchAwayProb * 100).roundToInt()
                        Text(
                            text = "Live Bayesian Update (${pred.liveMinute ?: 1}') · Pre-match 1/X/2: $pre1/$preX/$pre2%",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFFCA5A5)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "DC: 1X $dc1X% · X2 $dcX2% · 12 $dc12%",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF10B981)
                        )
                        Text(
                            text = "DNB: $dnbH% / $dnbA%",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF38BDF8)
                        )
                    }

                    if (topScore != null) {
                        Text(
                            text = "Top Score: ${topScore.homeGoals}-${topScore.awayGoals} (${(topScore.probability * 100).roundToInt()}%)",
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF94A3B8)
                        )
                    }
                }
            }

            if (pred.dataQuality == "insufficient") {
                Text(
                    text = stringResource(R.string.insufficient_data),
                    color = Color(0xFFF59E0B),
                    style = MaterialTheme.typography.labelSmall
                )
            }
            Text(
                text = stringResource(R.string.disclaimer),
                style = MaterialTheme.typography.labelSmall,
                color = Color(0xFF64748B)
            )
        }
    }
}
