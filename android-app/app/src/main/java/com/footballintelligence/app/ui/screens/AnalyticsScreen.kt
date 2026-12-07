package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.ui.FootballUiState
import kotlin.math.roundToInt

@Composable
fun AnalyticsTab(state: FootballUiState, onRunChallenger: () -> Unit) {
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
            Button(onClick = onRunChallenger) {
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
