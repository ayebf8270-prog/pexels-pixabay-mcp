package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.engine.CanonicalFixtureStatus
import com.footballintelligence.app.engine.MostLikelyOutcome
import com.footballintelligence.app.engine.PredictionOutput
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

enum class MainTab {
    DASHBOARD,
    MATCHES,
    PREDICTIONS,
    ANALYTICS,
    SETTINGS
}

@Composable
fun formatLeagueLabel(leagueId: String): String = when (leagueId) {
    "eng.1" -> stringResource(R.string.league_eng_1)
    "esp.1" -> stringResource(R.string.league_esp_1)
    "ita.1" -> stringResource(R.string.league_ita_1)
    "ger.1" -> stringResource(R.string.league_ger_1)
    "fra.1" -> stringResource(R.string.league_fra_1)
    "uefa.champions" -> stringResource(R.string.league_ucl)
    else -> leagueId
}

@Composable
fun formatLocalKickoff(epochMs: Long): String {
    val dash = stringResource(R.string.score_dash)
    return runCatching {
        Instant.ofEpochMilli(epochMs)
            .atZone(ZoneId.systemDefault())
            .format(DateTimeFormatter.ofPattern("MMM dd · HH:mm", Locale.US))
    }.getOrDefault(dash)
}

@Composable
fun formatCanonicalStatusLabel(status: CanonicalFixtureStatus): String = when (status) {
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
fun formatMostLikelyLabel(
    outcome: MostLikelyOutcome,
    homeName: String,
    awayName: String
): String {
    return when (outcome) {
        MostLikelyOutcome.DRAW -> stringResource(R.string.outcome_draw)
        MostLikelyOutcome.HOME_WIN -> stringResource(R.string.outcome_team_win, homeName)
        MostLikelyOutcome.AWAY_WIN -> stringResource(R.string.outcome_team_win, awayName)
    }
}

@Composable
fun KpiCard(label: String, value: String, modifier: Modifier = Modifier) {
    Card(modifier = modifier, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.padding(12.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = Color(0xFF94A3B8))
            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
fun ProbCell(label: String, value: String, highlight: Boolean = false, modifier: Modifier = Modifier) {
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
fun PredictionCard(pred: PredictionOutput) {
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
        "high" -> stringResource(R.string.quality_high)
        "moderate" -> stringResource(R.string.quality_moderate)
        else -> stringResource(R.string.quality_limited)
    }
    val qualityColor = when (pred.dataQuality) {
        "high" -> Color(0xFF34D399)
        "moderate" -> Color(0xFF38BDF8)
        else -> Color(0xFFF59E0B)
    }
    val leagueLabel = formatLeagueLabel(pred.leagueId)
    val kickoffFormatted = formatLocalKickoff(pred.kickoffEpochMs)

    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                val statusText = if (pred.isLiveAdjusted && pred.liveHomeScore != null && pred.liveAwayScore != null) {
                    val clockLabel = if (pred.livePeriod == "HT") {
                        stringResource(R.string.halftime_badge)
                    } else {
                        stringResource(R.string.live_minute_fmt, pred.liveMinute ?: 1)
                    }
                    stringResource(
                        R.string.live_card_header,
                        leagueLabel,
                        clockLabel,
                        pred.liveHomeScore,
                        pred.liveAwayScore
                    )
                } else {
                    stringResource(
                        R.string.card_header_meta,
                        leagueLabel,
                        formatCanonicalStatusLabel(pred.fixtureStatus)
                    )
                }
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = if (pred.isLiveAdjusted) FontWeight.Bold else FontWeight.Normal,
                    color = if (pred.fixtureStatus == CanonicalFixtureStatus.LIVE) Color(0xFFEF4444) else Color(0xFF94A3B8)
                )
                Text(
                    text = stringResource(R.string.quality_confidence_fmt, qualityText, pred.confidenceLabel.uppercase()),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = qualityColor
                )
            }

            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val matchHeader = if (pred.isLiveAdjusted && pred.liveHomeScore != null && pred.liveAwayScore != null) {
                        stringResource(
                            R.string.match_live_score_format,
                            pred.homeTeamName,
                            pred.liveHomeScore,
                            pred.liveAwayScore,
                            pred.awayTeamName
                        )
                    } else {
                        stringResource(
                            R.string.match_vs_kickoff_format,
                            pred.homeTeamName,
                            pred.awayTeamName,
                            kickoffFormatted
                        )
                    }
                    Text(
                        text = matchHeader,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )

                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        ProbCell(
                            label = stringResource(R.string.prob_cell_home),
                            value = stringResource(R.string.percent_fmt, p1),
                            highlight = pred.mostLikelyOutcome == MostLikelyOutcome.HOME_WIN,
                            modifier = Modifier.weight(1f)
                        )
                        ProbCell(
                            label = stringResource(R.string.prob_cell_draw),
                            value = stringResource(R.string.percent_fmt, px),
                            highlight = pred.mostLikelyOutcome == MostLikelyOutcome.DRAW,
                            modifier = Modifier.weight(1f)
                        )
                        ProbCell(
                            label = stringResource(R.string.prob_cell_away),
                            value = stringResource(R.string.percent_fmt, p2),
                            highlight = pred.mostLikelyOutcome == MostLikelyOutcome.AWAY_WIN,
                            modifier = Modifier.weight(1f)
                        )
                    }

                    Text(
                        text = stringResource(
                            R.string.most_likely_line_fmt,
                            stringResource(R.string.most_likely_label),
                            formatMostLikelyLabel(pred.mostLikelyOutcome, pred.homeTeamName, pred.awayTeamName),
                            (pred.mostLikelyProb * 100).roundToInt(),
                            pred.modelVersion
                        ),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(0xFF34D399)
                    )

                    val xgLabel = stringResource(if (pred.isLiveAdjusted) R.string.rem_xg_label else R.string.xg_label)
                    Text(
                        text = stringResource(
                            R.string.xg_metrics_line_fmt,
                            xgLabel,
                            pred.expectedHomeGoals.toString(),
                            pred.expectedAwayGoals.toString(),
                            (pred.bttsProb * 100).roundToInt(),
                            (pred.over25Prob * 100).roundToInt(),
                            pred.homeElo,
                            pred.awayElo
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = Color(0xFFCBD5E1)
                    )

                    if (pred.isLiveAdjusted) {
                        Text(
                            text = stringResource(R.string.live_unverified_estimate),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = Color(0xFFF59E0B)
                        )
                    }

                    if (pred.isLiveAdjusted && pred.preMatchHomeProb != null && pred.preMatchDrawProb != null && pred.preMatchAwayProb != null) {
                        val pre1 = (pred.preMatchHomeProb * 100).roundToInt()
                        val preX = (pred.preMatchDrawProb * 100).roundToInt()
                        val pre2 = (pred.preMatchAwayProb * 100).roundToInt()
                        Text(
                            text = stringResource(
                                R.string.live_prematch_summary_fmt,
                                pre1,
                                preX,
                                pre2,
                                pred.liveMinute ?: 1
                            ),
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFFFCA5A5)
                        )
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = stringResource(R.string.dc_line_fmt, dc1X, dcX2, dc12),
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF10B981)
                        )
                        Text(
                            text = stringResource(R.string.dnb_line_fmt, dnbH, dnbA),
                            style = MaterialTheme.typography.labelSmall,
                            color = Color(0xFF38BDF8)
                        )
                    }

                    if (topScore != null) {
                        Text(
                            text = stringResource(
                                R.string.top_score_fmt,
                                topScore.homeGoals,
                                topScore.awayGoals,
                                (topScore.probability * 100).roundToInt()
                            ),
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
