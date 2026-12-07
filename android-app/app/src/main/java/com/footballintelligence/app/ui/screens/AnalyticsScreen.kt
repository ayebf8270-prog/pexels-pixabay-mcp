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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.ui.FootballUiState
import com.footballintelligence.app.ui.resolve
import kotlin.math.roundToInt

@Composable
private fun formatAccText(matchesEvaluated: Int, accuracy: Double): String {
    return if (matchesEvaluated >= 80) {
        stringResource(R.string.percent_fmt, (accuracy * 100).roundToInt())
    } else {
        stringResource(R.string.accuracy_insufficient_n, matchesEvaluated)
    }
}

@Composable
fun AnalyticsTab(state: FootballUiState, onRunChallenger: () -> Unit) {
    val split = state.splitReport
    val settled = remember(state.savedPredictions) {
        state.savedPredictions.filter { it.outcomeStatus == "SETTLED" }
    }
    val settledHits = remember(settled) {
        settled.count { it.isCorrect == true }
    }

    LazyColumn(
        modifier = Modifier.testTag("analytics_list"),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(state.championSummary.modelVersion, fontWeight = FontWeight.Bold)
                        if (split != null && split.testCount > 0) {
                            Text(
                                text = stringResource(R.string.strict_split_fmt, split.trainCount, split.valCount, split.testCount),
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFF38BDF8)
                            )
                        }
                        Text(
                            stringResource(
                                R.string.metrics_acc_f1_fmt,
                                formatAccText(state.championSummary.matchesEvaluated, state.championSummary.accuracy),
                                state.championSummary.macroF1.toString()
                            )
                        )
                        Text(
                            stringResource(
                                R.string.metrics_loss_fmt,
                                state.championSummary.logLoss.toString(),
                                state.championSummary.brierScore.toString(),
                                state.championSummary.calibrationError.toString()
                            )
                        )
                        HorizontalDivider(Modifier.padding(vertical = 4.dp))
                        if (split != null && split.testCount > 0) {
                            Text(
                                text = stringResource(
                                    R.string.baseline_majority_fmt,
                                    formatAccText(split.majorityBaseline.matchesEvaluated, split.majorityBaseline.accuracy),
                                    split.majorityBaseline.logLoss.toString()
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                            Text(
                                text = stringResource(
                                    R.string.baseline_empirical_fmt,
                                    formatAccText(split.historicalBaseline.matchesEvaluated, split.historicalBaseline.accuracy),
                                    split.historicalBaseline.logLoss.toString()
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                            Text(
                                text = stringResource(
                                    R.string.baseline_poisson_fmt,
                                    formatAccText(split.poissonBaseline.matchesEvaluated, split.poissonBaseline.accuracy),
                                    split.poissonBaseline.logLoss.toString()
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                        } else {
                            Text(
                                text = stringResource(
                                    R.string.baseline_fallback_fmt,
                                    state.baselineSummary.modelVersion,
                                    state.baselineSummary.logLoss.toString()
                                )
                            )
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
                            Text(stringResource(R.string.cm_row_h_fmt, matrix[0][0], matrix[0][1], matrix[0][2]), style = MaterialTheme.typography.bodySmall)
                            Text(stringResource(R.string.cm_row_d_fmt, matrix[1][0], matrix[1][1], matrix[1][2]), style = MaterialTheme.typography.bodySmall)
                            Text(stringResource(R.string.cm_row_a_fmt, matrix[2][0], matrix[2][1], matrix[2][2]), style = MaterialTheme.typography.bodySmall)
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
                Text(it.resolve(), style = MaterialTheme.typography.bodySmall)
            }
        }
        item {
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(stringResource(R.string.tracker_section), fontWeight = FontWeight.Bold)
                    Text(
                        text = stringResource(R.string.tracker_counts_fmt, state.savedPredictions.size, settled.size, settledHits),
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
                        Text(stringResource(R.string.match_vs_format, rec.homeTeamName, rec.awayTeamName), fontWeight = FontWeight.SemiBold)
                        Text(
                            text = stringResource(
                                R.string.saved_pred_probs_fmt,
                                rec.mostLikelyOutcome,
                                (rec.homeWinProb * 100).roundToInt(),
                                (rec.drawProb * 100).roundToInt(),
                                (rec.awayWinProb * 100).roundToInt()
                            ),
                            style = MaterialTheme.typography.bodySmall
                        )
                        val resultLine = if (rec.outcomeStatus == "SETTLED") {
                            stringResource(
                                R.string.saved_pred_settled_fmt,
                                rec.actualHomeScore ?: 0,
                                rec.actualAwayScore ?: 0,
                                rec.actualOutcome ?: "",
                                (rec.isCorrect == true).toString(),
                                (rec.logLoss ?: 0.0).toString()
                            )
                        } else {
                            stringResource(R.string.saved_pred_pending_fmt, rec.outcomeStatus)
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
