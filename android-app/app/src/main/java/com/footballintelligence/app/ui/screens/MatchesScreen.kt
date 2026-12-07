package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.engine.CanonicalFixtureStatus
import com.footballintelligence.app.engine.StatisticalEngine
import com.footballintelligence.app.ui.FootballUiState

@Composable
fun MatchesTab(state: FootballUiState) {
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
                val leagueLabel = formatLeagueLabel(m.leagueId)
                val statusLabel = formatCanonicalStatusLabel(canonical)
                val kickoffStr = formatLocalKickoff(m.kickoffEpochMs)
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(Modifier.weight(1f)) {
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = stringResource(R.string.match_vs_format, m.homeTeamName, m.awayTeamName),
                                    fontWeight = FontWeight.SemiBold
                                )
                            }
                            Text(
                                text = stringResource(R.string.match_row_meta, leagueLabel, statusLabel, kickoffStr),
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFF94A3B8)
                            )
                        }
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            Column(horizontalAlignment = Alignment.End) {
                                Text(
                                    text = if (m.homeScore != null && m.awayScore != null) {
                                        stringResource(R.string.match_score_pair, m.homeScore, m.awayScore)
                                    } else {
                                        stringResource(R.string.score_dash)
                                    },
                                    fontWeight = FontWeight.Bold
                                )
                                if (m.homeHalfScore != null && m.awayHalfScore != null) {
                                    Text(
                                        text = stringResource(R.string.halftime_score_fmt, m.homeHalfScore, m.awayHalfScore),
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
