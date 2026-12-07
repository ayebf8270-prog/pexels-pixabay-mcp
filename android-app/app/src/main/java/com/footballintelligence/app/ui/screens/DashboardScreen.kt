package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.ui.FootballUiState
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun DashboardTab(state: FootballUiState, onSync: () -> Unit) {
    val completedCount = remember(state.matches) {
        state.matches.count { StatisticalEngine.isCompletedVerifiedFixture(it.toEngineMatch()) }
    }
    val accuracyValue = if (state.championSummary.matchesEvaluated >= 80) {
        stringResource(R.string.percent_fmt, (state.championSummary.accuracy * 100).roundToInt())
    } else {
        stringResource(R.string.accuracy_insufficient_n, state.championSummary.matchesEvaluated)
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
                    value = accuracyValue,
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
                    onClick = onSync,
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
                    text = state.championSummary.modelVersion,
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
                PredictionCard(livePred)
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
                PredictionCard(pred)
            }
        }
    }
}
