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

fun formatLeagueLabel(leagueId: String, isArabic: Boolean): String = when (leagueId) {
    "eng.1" -> if (isArabic) "الدوري الإنجليزي" else "Premier League"
    "esp.1" -> if (isArabic) "الدوري الإسباني" else "La Liga"
    "ita.1" -> if (isArabic) "الدوري الإيطالي" else "Serie A"
    "ger.1" -> if (isArabic) "الدوري الألماني" else "Bundesliga"
    "fra.1" -> if (isArabic) "الدوري الفرنسي" else "Ligue 1"
    "uefa.champions" -> if (isArabic) "دوري أبطال أوروبا" else "Champions League"
    else -> leagueId
}

fun formatLocalKickoff(epochMs: Long): String = runCatching {
    Instant.ofEpochMilli(epochMs)
        .atZone(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("MMM dd · HH:mm", Locale.US))
}.getOrDefault("—")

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
    awayName: String,
    isArabic: Boolean
): String {
    return when (outcome) {
        MostLikelyOutcome.DRAW -> if (isArabic) "تعادل (DRAW)" else "DRAW (X)"
        MostLikelyOutcome.HOME_WIN -> if (isArabic) "فوز $homeName" else "$homeName Win"
        MostLikelyOutcome.AWAY_WIN -> if (isArabic) "فوز $awayName" else "$awayName Win"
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
fun PredictionCard(pred: PredictionOutput, isArabic: Boolean = false) {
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
