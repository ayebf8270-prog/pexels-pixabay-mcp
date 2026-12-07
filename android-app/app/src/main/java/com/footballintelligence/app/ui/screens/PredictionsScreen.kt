package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.ui.FootballUiState

@Composable
fun PredictionsTab(state: FootballUiState, onSavePrediction: (PredictionOutput) -> Unit) {
    val active = state.predictions.firstOrNull()
    var homeOdds by remember { mutableStateOf("2.10") }
    var drawOdds by remember { mutableStateOf("3.40") }
    var awayOdds by remember { mutableStateOf("3.50") }

    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (active != null) {
            item {
                PredictionCard(active)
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
                                Text(
                                    stringResource(
                                        R.string.overround_best_summary,
                                        edge.overroundPct.toString(),
                                        edge.bestSide,
                                        edge.bestEdgePct.toString()
                                    )
                                )
                                if (edge.quarterKellyPct > 0.0) {
                                    Text(
                                        text = stringResource(R.string.quarter_kelly_summary, edge.quarterKellyPct.toString()),
                                        color = Color(0xFF10B981),
                                        style = MaterialTheme.typography.labelMedium
                                    )
                                }
                            }
                        }
                        Button(onClick = { onSavePrediction(active) }) {
                            Text(stringResource(R.string.tracker_section))
                        }
                    }
                }
            }
        }
        items(state.predictions.drop(1).take(15), key = { it.matchId }) { p ->
            PredictionCard(p)
        }
    }
}
