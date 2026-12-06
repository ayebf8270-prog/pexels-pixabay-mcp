package com.footballintelligence.app.engine

import java.text.Normalizer
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

enum class CanonicalFixtureStatus {
    SCHEDULED,
    TIMED,
    LIVE,
    FINISHED,
    POSTPONED,
    CANCELLED,
    ABANDONED,
    UNKNOWN
}

enum class MostLikelyOutcome {
    HOME_WIN,
    DRAW,
    AWAY_WIN
}

data class EngineMatch(
    val id: String,
    val leagueId: String,
    val kickoffEpochMs: Long,
    val status: String, // "scheduled", "timed", "live", "completed", "postponed", "cancelled", "abandoned", "unknown"
    val homeTeamId: String,
    val homeTeamName: String,
    val awayTeamId: String,
    val awayTeamName: String,
    val homeScore: Int?,
    val awayScore: Int?,
    val sourceName: String,
    val validationStatus: String,
    val authoritativeStatus: CanonicalFixtureStatus = StatisticalEngine.fromLegacyStatus(status)
)

data class ModelParameters(
    val version: String = "v1.3-dixon-coles-selective",
    val rho: Double = -0.11,
    val homeAdvantageElo: Double = 35.0,
    val homeGoalBoost: Double = 1.12,
    val eloBlendWeight: Double = 0.30,
    val timeDecayHalfLifeDays: Double = 75.0,
    val shrinkagePriorMatches: Double = 3.0
)

data class ScorelineProb(val homeGoals: Int, val awayGoals: Int, val probability: Double)

data class PredictionOutput(
    val matchId: String,
    val leagueId: String,
    val homeTeamName: String,
    val awayTeamName: String,
    val kickoffEpochMs: Long,
    val modelVersion: String,
    val homeWinProb: Double,
    val drawProb: Double,
    val awayWinProb: Double,
    val mostLikelyOutcome: MostLikelyOutcome,
    val mostLikelyProb: Double,
    val expectedHomeGoals: Double,
    val expectedAwayGoals: Double,
    val over25Prob: Double,
    val bttsProb: Double,
    val firstHalfHomeProb: Double,
    val firstHalfDrawProb: Double,
    val firstHalfAwayProb: Double,
    val topScorelines: List<ScorelineProb>,
    val homeElo: Int,
    val awayElo: Int,
    val dataQuality: String, // "high", "moderate", "insufficient"
    val confidenceLabel: String, // "high", "medium", "low"
    val fixtureStatus: CanonicalFixtureStatus,
    val entropyUncertainty: Double
)

data class OddsEdgeOutput(
    val overroundPct: Double,
    val fairHomeProb: Double,
    val fairDrawProb: Double,
    val fairAwayProb: Double,
    val homeEdgePct: Double,
    val drawEdgePct: Double,
    val awayEdgePct: Double,
    val bestSide: String,
    val bestEdgePct: Double,
    val quarterKellyPct: Double
)

data class EvaluationSummary(
    val modelVersion: String,
    val matchesEvaluated: Int,
    val accuracy: Double,
    val logLoss: Double,
    val brierScore: Double,
    val macroF1: Double = 0.0,
    val calibrationError: Double = 0.0,
    val confusionMatrix: List<List<Int>> = listOf(
        listOf(0, 0, 0),
        listOf(0, 0, 0),
        listOf(0, 0, 0)
    )
)

data class SplitEvaluationReport(
    val trainCount: Int,
    val valCount: Int,
    val testCount: Int,
    val majorityBaseline: EvaluationSummary,
    val historicalBaseline: EvaluationSummary,
    val poissonBaseline: EvaluationSummary,
    val championModel: EvaluationSummary
)

/**
 * High-speed O(1)-lookup team and league history index for chronological prediction & holdout backtesting.
 * Keeps numerical predictions identical to linear scans without O(N^2) allocations.
 */
private class TeamHistoryIndex {
    private val leagueGoals = HashMap<String, Pair<Int, Int>>() // leagueId -> (matchCount, totalGoals)
    private var globalMatches = 0
    private var globalGoals = 0

    // bucketKey ("leagueId:normClub") -> list of completed matches involving that club
    private val byLeagueClub = HashMap<String, MutableList<EngineMatch>>()
    // idKey ("leagueId:teamId") -> list of completed matches involving that teamId
    private val byTeamId = HashMap<String, MutableList<EngineMatch>>()
    // leagueId -> set of normalized club keys seen in that league (typically <= 24 clubs)
    private val leagueClubKeys = HashMap<String, MutableSet<String>>()

    fun addCompletedMatch(m: EngineMatch) {
        val goals = (m.homeScore ?: 0) + (m.awayScore ?: 0)
        val prev = leagueGoals[m.leagueId]
        leagueGoals[m.leagueId] = if (prev == null) 1 to goals else (prev.first + 1) to (prev.second + goals)
        globalMatches++
        globalGoals += goals

        val hNorm = StatisticalEngine.normalizeClubKey(m.homeTeamName)
        val aNorm = StatisticalEngine.normalizeClubKey(m.awayTeamName)

        if (hNorm.isNotBlank()) {
            leagueClubKeys.getOrPut(m.leagueId) { HashSet() }.add(hNorm)
            byLeagueClub.getOrPut("${m.leagueId}:$hNorm") { ArrayList() }.add(m)
        }
        if (aNorm.isNotBlank()) {
            leagueClubKeys.getOrPut(m.leagueId) { HashSet() }.add(aNorm)
            if (aNorm != hNorm) {
                byLeagueClub.getOrPut("${m.leagueId}:$aNorm") { ArrayList() }.add(m)
            }
        }
        byTeamId.getOrPut(m.homeTeamId) { ArrayList() }.add(m)
        if (m.awayTeamId != m.homeTeamId) {
            byTeamId.getOrPut(m.awayTeamId) { ArrayList() }.add(m)
        }
    }

    fun baseGoalRate(leagueId: String): Double {
        val lg = leagueGoals[leagueId]
        val (count, total) = if (lg != null && lg.first > 0) lg else (globalMatches to globalGoals)
        if (count <= 0) return 1.32
        val raw = total.toDouble() / (count * 2.0)
        return max(0.95, min(2.0, raw))
    }

    fun collectTeamMatches(leagueId: String, teamId: String, teamName: String, beforeKickoffMs: Long): List<EngineMatch> {
        val targetNorm = StatisticalEngine.normalizeClubKey(teamName)
        val seenIds = HashSet<String>(32)
        val out = ArrayList<EngineMatch>(32)

        fun appendList(list: List<EngineMatch>?) {
            if (list == null) return
            for (idx in list.indices) {
                val m = list[idx]
                if (m.kickoffEpochMs < beforeKickoffMs && seenIds.add(m.id)) {
                    out.add(m)
                }
            }
        }

        appendList(byTeamId[teamId])
        if (targetNorm.isNotBlank()) {
            appendList(byLeagueClub["$leagueId:$targetNorm"])
            val keys = leagueClubKeys[leagueId]
            if (keys != null) {
                for (k in keys) {
                    if (k != targetNorm && StatisticalEngine.clubsMatch(k, targetNorm)) {
                        appendList(byLeagueClub["$leagueId:$k"])
                    }
                }
            }
        }
        return out
    }
}

object StatisticalEngine {

    const val SCHEDULED_STALE_GRACE_MS = 15 * 60 * 1000L
    const val LIVE_STALE_MAX_MS = 4 * 60 * 60 * 1000L

    private val VALID_LEAGUES = setOf("eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions")

    private val REGEX_DIACRITICS = Regex("[\\u0300-\\u036f]")
    private val REGEX_PUNCT = Regex("['’./-]")
    private val REGEX_NON_ALNUM = Regex("[^a-z0-9\\s]")
    private val REGEX_MULTI_SPACE = Regex("\\s+")
    private val REGEX_CLUB_SUFFIXES = Regex(
        "\\b(fc|cf|afc|sc|ac|as|ss|us|ud|sd|rc|rcd|cd|ca|sv|tsv|vfl|vfb|fsv|bsc|ogc|osc|aj|tsg|acf|sco|es|kv|sk|fk|pae|stade|olympique|real|sporting|club|calcio|balompie|alsace|1|04|05|07|29|1899|1901|1907|1913)\\b"
    )

    private val clubKeyCache = ConcurrentHashMap<String, String>(256)

    private val CLUB_ALIASES = mapOf(
        "man utd" to "manchester united",
        "man united" to "manchester united",
        "manchester utd" to "manchester united",
        "man city" to "manchester city",
        "spurs" to "tottenham hotspur",
        "tottenham" to "tottenham hotspur",
        "wolves" to "wolverhampton wanderers",
        "wolverhampton" to "wolverhampton wanderers",
        "newcastle" to "newcastle united",
        "west ham" to "west ham united",
        "brighton" to "brighton hove albion",
        "brighton hove" to "brighton hove albion",
        "nottingham" to "nottingham forest",
        "nottm forest" to "nottingham forest",
        "bournemouth" to "afc bournemouth",
        "inter" to "internazionale",
        "inter milan" to "internazionale",
        "internazionale milano" to "internazionale",
        "ac milan" to "milan",
        "as roma" to "roma",
        "ss lazio" to "lazio",
        "hellas verona" to "verona",
        "us lecce" to "lecce",
        "acf fiorentina" to "fiorentina",
        "ssc napoli" to "napoli",
        "bayern" to "bayern munich",
        "bayern munchen" to "bayern munich",
        "fc bayern munchen" to "bayern munich",
        "bayer leverkusen" to "bayer 04 leverkusen",
        "leverkusen" to "bayer 04 leverkusen",
        "borussia dortmund" to "dortmund",
        "bvb" to "dortmund",
        "rb leipzig" to "leipzig",
        "eintracht frankfurt" to "frankfurt",
        "werder bremen" to "bremen",
        "sv werder bremen" to "bremen",
        "borussia monchengladbach" to "monchengladbach",
        "m gladbach" to "monchengladbach",
        "mainz 05" to "mainz",
        "1 fsv mainz 05" to "mainz",
        "1 fc koln" to "cologne",
        "fc koln" to "cologne",
        "koln" to "cologne",
        "tsg hoffenheim" to "hoffenheim",
        "tsg 1899 hoffenheim" to "hoffenheim",
        "1899 hoffenheim" to "hoffenheim",
        "sv 07 elversberg" to "elversberg",
        "hamburger sv" to "hamburg",
        "psg" to "paris saint germain",
        "paris sg" to "paris saint germain",
        "olympique lyonnais" to "lyon",
        "olympique marseille" to "marseille",
        "olympique de marseille" to "marseille",
        "stade rennais" to "rennes",
        "stade rennais 1901" to "rennes",
        "stade rennais fc 1901" to "rennes",
        "stade brestois" to "brest",
        "stade brestois 29" to "brest",
        "racing club de lens" to "lens",
        "rc lens" to "lens",
        "atletico madrid" to "atletico de madrid",
        "athletic bilbao" to "athletic club",
        "real betis" to "betis",
        "celta vigo" to "celta de vigo",
        "rcd espanyol de barcelona" to "espanyol",
        "sporting clube de portugal" to "sporting cp",
        "sporting lisbon" to "sporting cp"
    )

    private val AMBIGUOUS_SINGLE_TOKENS = setOf(
        "madrid", "milan", "united", "city", "athletic", "atletico", "paris", "bristol", "sheffield", "union", "racing"
    )

    private fun clamp(v: Double, lo: Double, hi: Double): Double = max(lo, min(hi, v))

    fun fromLegacyStatus(status: String?, auth: CanonicalFixtureStatus? = null): CanonicalFixtureStatus {
        if (auth != null) return auth
        return when (status?.lowercase()?.trim()) {
            "scheduled" -> CanonicalFixtureStatus.SCHEDULED
            "timed" -> CanonicalFixtureStatus.TIMED
            "live" -> CanonicalFixtureStatus.LIVE
            "completed", "finished" -> CanonicalFixtureStatus.FINISHED
            "postponed" -> CanonicalFixtureStatus.POSTPONED
            "cancelled", "canceled" -> CanonicalFixtureStatus.CANCELLED
            "abandoned", "suspended" -> CanonicalFixtureStatus.ABANDONED
            else -> CanonicalFixtureStatus.UNKNOWN
        }
    }

    fun toLegacyStatus(status: CanonicalFixtureStatus): String = when (status) {
        CanonicalFixtureStatus.SCHEDULED -> "scheduled"
        CanonicalFixtureStatus.TIMED -> "timed"
        CanonicalFixtureStatus.LIVE -> "live"
        CanonicalFixtureStatus.FINISHED -> "completed"
        CanonicalFixtureStatus.POSTPONED -> "postponed"
        CanonicalFixtureStatus.CANCELLED -> "cancelled"
        CanonicalFixtureStatus.ABANDONED -> "abandoned"
        CanonicalFixtureStatus.UNKNOWN -> "unknown"
    }

    fun mapEspnCanonicalStatus(statusName: String?, state: String?, hasValidKickoff: Boolean = true): CanonicalFixtureStatus {
        if (!hasValidKickoff) return CanonicalFixtureStatus.UNKNOWN
        val s = (statusName ?: "").trim().uppercase()
        val st = (state ?: "").trim().lowercase()
        return when {
            s.contains("ABANDONED") || s.contains("SUSPENDED") || s.contains("INTERRUPTED") -> CanonicalFixtureStatus.ABANDONED
            s.contains("CANCELLED") || s.contains("CANCELED") -> CanonicalFixtureStatus.CANCELLED
            s.contains("POSTPONED") || s.contains("DELAYED") -> CanonicalFixtureStatus.POSTPONED
            st == "in" || s.contains("PROGRESS") || s.contains("HALF") || s == "LIVE" -> CanonicalFixtureStatus.LIVE
            st == "post" || s.contains("FULL") || s.contains("FINAL") || s.contains("FINISHED") -> CanonicalFixtureStatus.FINISHED
            s == "STATUS_TIMED" || s == "TIMED" -> CanonicalFixtureStatus.TIMED
            st == "pre" || s.contains("SCHEDULED") -> CanonicalFixtureStatus.SCHEDULED
            else -> CanonicalFixtureStatus.UNKNOWN
        }
    }

    fun mapFootballDataCanonicalStatus(fdStatus: String?, hasValidKickoff: Boolean = true): CanonicalFixtureStatus {
        if (!hasValidKickoff) return CanonicalFixtureStatus.UNKNOWN
        return when ((fdStatus ?: "").trim().uppercase()) {
            "SCHEDULED" -> CanonicalFixtureStatus.SCHEDULED
            "TIMED" -> CanonicalFixtureStatus.TIMED
            "IN_PLAY", "PAUSED", "LIVE" -> CanonicalFixtureStatus.LIVE
            "FINISHED", "AWARDED" -> CanonicalFixtureStatus.FINISHED
            "POSTPONED" -> CanonicalFixtureStatus.POSTPONED
            "CANCELLED", "CANCELED" -> CanonicalFixtureStatus.CANCELLED
            "SUSPENDED", "ABANDONED", "INTERRUPTED" -> CanonicalFixtureStatus.ABANDONED
            else -> CanonicalFixtureStatus.UNKNOWN
        }
    }

    fun parseValidUtcEpochMs(rawDate: String?, nowMs: Long = System.currentTimeMillis()): Long? {
        if (rawDate.isNullOrBlank()) return null
        val epoch = runCatching { Instant.parse(rawDate.trim()).toEpochMilli() }.getOrNull() ?: return null
        val minEpoch = 1_577_836_800_000L // 2020-01-01T00:00:00Z
        val maxEpoch = nowMs + 730L * 86_400_000L
        return if (epoch in minEpoch..maxEpoch) epoch else null
    }

    fun validateFixtureStatus(match: EngineMatch, nowMs: Long = System.currentTimeMillis()): CanonicalFixtureStatus {
        if (match.leagueId !in VALID_LEAGUES || match.id.isBlank()) return CanonicalFixtureStatus.UNKNOWN
        if (match.homeTeamName.isBlank() || match.awayTeamName.isBlank() || match.homeTeamId == match.awayTeamId) {
            return CanonicalFixtureStatus.UNKNOWN
        }
        if (normalizeClubKey(match.homeTeamName) == normalizeClubKey(match.awayTeamName)) {
            return CanonicalFixtureStatus.UNKNOWN
        }
        if (match.kickoffEpochMs < 1_577_836_800_000L) return CanonicalFixtureStatus.UNKNOWN

        val base = fromLegacyStatus(match.status, match.authoritativeStatus)
        return when (base) {
            CanonicalFixtureStatus.FINISHED -> {
                if (match.homeScore != null && match.awayScore != null && match.homeScore >= 0 && match.awayScore >= 0) {
                    CanonicalFixtureStatus.FINISHED
                } else {
                    CanonicalFixtureStatus.UNKNOWN
                }
            }
            CanonicalFixtureStatus.POSTPONED, CanonicalFixtureStatus.CANCELLED, CanonicalFixtureStatus.ABANDONED -> base
            CanonicalFixtureStatus.SCHEDULED, CanonicalFixtureStatus.TIMED -> {
                if (match.kickoffEpochMs + SCHEDULED_STALE_GRACE_MS <= nowMs) {
                    CanonicalFixtureStatus.UNKNOWN
                } else if (match.homeScore != null || match.awayScore != null) {
                    CanonicalFixtureStatus.UNKNOWN
                } else {
                    base
                }
            }
            CanonicalFixtureStatus.LIVE -> {
                if (match.kickoffEpochMs + LIVE_STALE_MAX_MS <= nowMs) {
                    CanonicalFixtureStatus.UNKNOWN
                } else {
                    CanonicalFixtureStatus.LIVE
                }
            }
            CanonicalFixtureStatus.UNKNOWN -> CanonicalFixtureStatus.UNKNOWN
        }
    }

    fun isUpcomingConfirmedFixture(match: EngineMatch, nowMs: Long = System.currentTimeMillis()): Boolean {
        val status = validateFixtureStatus(match, nowMs)
        return (status == CanonicalFixtureStatus.SCHEDULED || status == CanonicalFixtureStatus.TIMED) &&
            match.kickoffEpochMs > nowMs &&
            match.homeScore == null &&
            match.awayScore == null
    }

    fun isConfirmedLiveFixture(match: EngineMatch, nowMs: Long = System.currentTimeMillis()): Boolean =
        validateFixtureStatus(match, nowMs) == CanonicalFixtureStatus.LIVE

    fun isCompletedVerifiedFixture(match: EngineMatch): Boolean =
        validateFixtureStatus(match) == CanonicalFixtureStatus.FINISHED &&
            match.homeScore != null &&
            match.awayScore != null

    fun normalizeClubKey(name: String): String {
        if (name.isBlank()) return ""
        clubKeyCache[name]?.let { return it }

        val rawAlpha = Normalizer.normalize(name, Normalizer.Form.NFD)
            .replace(REGEX_DIACRITICS, "")
            .replace("ø", "o").replace("Ø", "o")
            .replace("æ", "ae").replace("Æ", "ae")
            .replace("ß", "ss")
            .lowercase()
            .replace(REGEX_PUNCT, " ")
            .replace("&", " ")
            .replace(REGEX_NON_ALNUM, " ")
            .replace(REGEX_MULTI_SPACE, " ")
            .trim()

        val result = CLUB_ALIASES[rawAlpha] ?: run {
            val cleaned = rawAlpha
                .replace(REGEX_CLUB_SUFFIXES, " ")
                .replace(REGEX_MULTI_SPACE, " ")
                .trim()
            CLUB_ALIASES[cleaned] ?: cleaned.ifBlank { rawAlpha }
        }

        if (clubKeyCache.size > 4096) {
            clubKeyCache.clear()
        }
        clubKeyCache[name] = result
        return result
    }

    fun clubsMatch(keyA: String, keyB: String): Boolean {
        if (keyA.isBlank() || keyB.isBlank()) return false
        if (keyA == keyB) return true
        val compactA = keyA.replace(" ", "")
        val compactB = keyB.replace(" ", "")
        if (compactA == compactB) return true
        val aMulti = keyA.contains(' ')
        val bMulti = keyB.contains(' ')
        if (!aMulti && !bMulti) return false
        val shorter = if (keyA.length <= keyB.length) keyA else keyB
        val longer = if (keyA.length > keyB.length) keyA else keyB
        return shorter.length >= 6 &&
            shorter !in AMBIGUOUS_SINGLE_TOKENS &&
            longer.split(" ").contains(shorter)
    }

    fun normalizeProbabilityTriple(rawH: Double, rawD: Double, rawA: Double): Triple<Double, Double, Double> {
        val h = max(0.0, rawH)
        val d = max(0.0, rawD)
        val a = max(0.0, rawA)
        val sum = h + d + a
        val sH = if (sum > 0) h / sum else 0.44
        val sD = if (sum > 0) d / sum else 0.27
        val sA = if (sum > 0) a / sum else 0.29

        val totalBp = 10_000
        val targets = doubleArrayOf(sH * totalBp, sD * totalBp, sA * totalBp)
        val floors = IntArray(3) { targets[it].toInt() }
        var rem = totalBp - (floors[0] + floors[1] + floors[2])
        val order = (0..2).sortedByDescending { targets[it] - floors[it] }
        var k = 0
        while (rem > 0) {
            floors[order[k % 3]] += 1
            rem--
            k++
        }
        return Triple(floors[0] / 10_000.0, floors[1] / 10_000.0, floors[2] / 10_000.0)
    }

    fun deriveMostLikelyOutcome(homeProb: Double, drawProb: Double, awayProb: Double): Pair<MostLikelyOutcome, Double> {
        return when {
            drawProb >= homeProb && drawProb >= awayProb -> MostLikelyOutcome.DRAW to drawProb
            awayProb > homeProb && awayProb > drawProb -> MostLikelyOutcome.AWAY_WIN to awayProb
            else -> MostLikelyOutcome.HOME_WIN to homeProb
        }
    }

    private fun canonicalTeamKey(leagueId: String, teamId: String, teamName: String): String {
        val norm = normalizeClubKey(teamName)
        return if (norm.isNotBlank()) "$leagueId:$norm" else teamId
    }

    private fun roundTo(v: Double, decimals: Int): Double {
        val f = 10.0.pow(decimals)
        return (v * f).roundToInt() / f
    }

    fun poissonPmf(k: Int, lambda: Double): Double {
        if (lambda <= 0.0) return if (k == 0) 1.0 else 0.0
        var fact = 1.0
        for (i in 2..k) fact *= i
        return (lambda.pow(k) * exp(-lambda)) / fact
    }

    fun dixonColesTau(i: Int, j: Int, lambda: Double, mu: Double, rho: Double): Double {
        return when {
            i == 0 && j == 0 -> max(0.01, 1.0 - lambda * mu * rho)
            i == 0 && j == 1 -> max(0.01, 1.0 + lambda * rho)
            i == 1 && j == 0 -> max(0.01, 1.0 + mu * rho)
            i == 1 && j == 1 -> max(0.01, 1.0 - rho)
            else -> 1.0
        }
    }

    private fun updateEloInPlace(elo: MutableMap<String, Double>, m: EngineMatch, homeAdvantageElo: Double) {
        val hKey = canonicalTeamKey(m.leagueId, m.homeTeamId, m.homeTeamName)
        val aKey = canonicalTeamKey(m.leagueId, m.awayTeamId, m.awayTeamName)
        val rH = elo[hKey] ?: elo[m.homeTeamId] ?: 1500.0
        val rA = elo[aKey] ?: elo[m.awayTeamId] ?: 1500.0
        val hs = m.homeScore ?: 0
        val asVal = m.awayScore ?: 0
        val expH = 1.0 / (1.0 + 10.0.pow((rA - (rH + homeAdvantageElo)) / 400.0))
        val actualH = when {
            hs > asVal -> 1.0
            hs == asVal -> 0.5
            else -> 0.0
        }
        val diff = abs(hs - asVal)
        val mov = if (diff <= 1) 1.0 else ln((diff + 1).toDouble())
        val k = 24.0 * mov
        val nextH = rH + k * (actualH - expH)
        val nextA = rA + k * ((1.0 - actualH) - (1.0 - expH))
        elo[hKey] = nextH
        elo[m.homeTeamId] = nextH
        elo[aKey] = nextA
        elo[m.awayTeamId] = nextA
    }

    fun computeChronologicalEloMap(
        completed: List<EngineMatch>,
        params: ModelParameters
    ): Map<String, Double> {
        val elo = HashMap<String, Double>(256)
        val sorted = completed
            .filter { isCompletedVerifiedFixture(it) }
            .sortedBy { it.kickoffEpochMs }

        for (m in sorted) {
            updateEloInPlace(elo, m, params.homeAdvantageElo)
        }
        return elo
    }

    private fun sameTeam(
        mLeagueId: String,
        mTeamId: String,
        mTeamName: String,
        targetLeagueId: String,
        targetId: String,
        targetCanonKey: String,
        targetNorm: String
    ): Boolean {
        if (mTeamId == targetId) return true
        if (mLeagueId != targetLeagueId) return false
        if (canonicalTeamKey(mLeagueId, mTeamId, mTeamName) == targetCanonKey) return true
        return clubsMatch(normalizeClubKey(mTeamName), targetNorm)
    }

    private fun predictMatchWithIndex(
        match: EngineMatch,
        index: TeamHistoryIndex,
        params: ModelParameters,
        eloMap: Map<String, Double>
    ): PredictionOutput {
        val baseGoalRate = index.baseGoalRate(match.leagueId)

        fun teamRates(teamId: String, teamName: String): Triple<Double, Double, Int> {
            val targetNorm = normalizeClubKey(teamName)
            val targetCanon = canonicalTeamKey(match.leagueId, teamId, teamName)
            val candidates = index.collectTeamMatches(match.leagueId, teamId, teamName, match.kickoffEpochMs)
            var wSum = 0.0
            var gfSum = 0.0
            var gaSum = 0.0
            var count = 0
            val halfLife = max(7.0, params.timeDecayHalfLifeDays)
            for (idx in candidates.indices) {
                val m = candidates[idx]
                val isHome = sameTeam(m.leagueId, m.homeTeamId, m.homeTeamName, match.leagueId, teamId, targetCanon, targetNorm)
                val isAway = !isHome && sameTeam(m.leagueId, m.awayTeamId, m.awayTeamName, match.leagueId, teamId, targetCanon, targetNorm)
                if (!isHome && !isAway) continue
                count++
                val ageDays = max(0.0, (match.kickoffEpochMs - m.kickoffEpochMs) / 86_400_000.0)
                val w = exp((-ln(2.0) * ageDays) / halfLife)
                gfSum += w * (if (isHome) m.homeScore ?: 0 else m.awayScore ?: 0)
                gaSum += w * (if (isHome) m.awayScore ?: 0 else m.homeScore ?: 0)
                wSum += w
            }
            val priorW = params.shrinkagePriorMatches
            val atk = clamp(((gfSum + priorW * baseGoalRate) / (wSum + priorW)) / baseGoalRate, 0.5, 2.1)
            val def = clamp(((gaSum + priorW * baseGoalRate) / (wSum + priorW)) / baseGoalRate, 0.5, 2.1)
            return Triple(atk, def, count)
        }

        val (hAtk, hDef, hCount) = teamRates(match.homeTeamId, match.homeTeamName)
        val (aAtk, aDef, aCount) = teamRates(match.awayTeamId, match.awayTeamName)

        val lambdaH = clamp(baseGoalRate * params.homeGoalBoost * hAtk * aDef, 0.25, 4.2)
        val lambdaA = clamp((baseGoalRate / sqrt(params.homeGoalBoost)) * aAtk * hDef, 0.20, 4.0)

        val scorelines = ArrayList<ScorelineProb>(64)
        var pHome = 0.0
        var pDraw = 0.0
        var pAway = 0.0
        var over25 = 0.0
        var btts = 0.0
        var mass = 0.0

        val pmfH = DoubleArray(8) { poissonPmf(it, lambdaH) }
        val pmfA = DoubleArray(8) { poissonPmf(it, lambdaA) }
        val rawGrid = Array(8) { DoubleArray(8) }
        for (i in 0..7) {
            for (j in 0..7) {
                val p = pmfH[i] * pmfA[j] * dixonColesTau(i, j, lambdaH, lambdaA, params.rho)
                rawGrid[i][j] = p
                mass += p
            }
        }
        val normMass = if (mass > 0.0) mass else 1.0
        for (i in 0..7) {
            for (j in 0..7) {
                val p = rawGrid[i][j] / normMass
                scorelines.add(ScorelineProb(i, j, roundTo(p, 4)))
                when {
                    i > j -> pHome += p
                    i == j -> pDraw += p
                    else -> pAway += p
                }
                if (i + j > 2.5) over25 += p
                if (i >= 1 && j >= 1) btts += p
            }
        }

        val hCanon = canonicalTeamKey(match.leagueId, match.homeTeamId, match.homeTeamName)
        val aCanon = canonicalTeamKey(match.leagueId, match.awayTeamId, match.awayTeamName)
        val hElo = eloMap[hCanon] ?: eloMap[match.homeTeamId] ?: 1500.0
        val aElo = eloMap[aCanon] ?: eloMap[match.awayTeamId] ?: 1500.0
        val eloDiff = hElo + params.homeAdvantageElo - aElo
        val eloDraw = clamp(0.28 * exp(-(eloDiff * eloDiff) / (2.0 * 260.0 * 260.0)), 0.14, 0.31)
        val eloExp = 1.0 / (1.0 + 10.0.pow(-eloDiff / 400.0))
        val eloHome = (1.0 - eloDraw) * eloExp
        val eloAway = (1.0 - eloDraw) * (1.0 - eloExp)

        val wElo = clamp(params.eloBlendWeight, 0.0, 0.6)
        val (finalH, finalD, finalA) = normalizeProbabilityTriple(
            (1.0 - wElo) * pHome + wElo * eloHome,
            (1.0 - wElo) * pDraw + wElo * eloDraw,
            (1.0 - wElo) * pAway + wElo * eloAway
        )
        val (mostLikelyOutcome, mostLikelyProb) = deriveMostLikelyOutcome(finalH, finalD, finalA)

        // First Half (1H) ~ 0.44 intensity
        var fhH = 0.0
        var fhD = 0.0
        var fhA = 0.0
        val fhPmfH = DoubleArray(5) { poissonPmf(it, lambdaH * 0.44) }
        val fhPmfA = DoubleArray(5) { poissonPmf(it, lambdaA * 0.44) }
        for (i in 0..4) {
            for (j in 0..4) {
                val p = fhPmfH[i] * fhPmfA[j]
                when {
                    i > j -> fhH += p
                    i == j -> fhD += p
                    else -> fhA += p
                }
            }
        }
        val (fhFinalH, fhFinalD, fhFinalA) = normalizeProbabilityTriple(fhH, fhD, fhA)

        val entropy = -(
            max(1e-6, finalH) * ln(max(1e-6, finalH)) +
                max(1e-6, finalD) * ln(max(1e-6, finalD)) +
                max(1e-6, finalA) * ln(max(1e-6, finalA))
            ) / ln(3.0)

        val quality = when {
            hCount < 3 || aCount < 3 -> "insufficient"
            hCount >= 10 && aCount >= 10 -> "high"
            else -> "moderate"
        }
        val confidence = when {
            quality == "insufficient" || mostLikelyProb < 0.42 -> "low"
            quality == "high" && mostLikelyProb >= 0.56 -> "high"
            else -> "medium"
        }

        return PredictionOutput(
            matchId = match.id,
            leagueId = match.leagueId,
            homeTeamName = match.homeTeamName,
            awayTeamName = match.awayTeamName,
            kickoffEpochMs = match.kickoffEpochMs,
            modelVersion = params.version,
            homeWinProb = finalH,
            drawProb = finalD,
            awayWinProb = finalA,
            mostLikelyOutcome = mostLikelyOutcome,
            mostLikelyProb = mostLikelyProb,
            expectedHomeGoals = roundTo(lambdaH, 2),
            expectedAwayGoals = roundTo(lambdaA, 2),
            over25Prob = roundTo(over25, 4),
            bttsProb = roundTo(btts, 4),
            firstHalfHomeProb = fhFinalH,
            firstHalfDrawProb = fhFinalD,
            firstHalfAwayProb = fhFinalA,
            topScorelines = scorelines.sortedByDescending { it.probability }.take(4),
            homeElo = hElo.roundToInt(),
            awayElo = aElo.roundToInt(),
            dataQuality = quality,
            confidenceLabel = confidence,
            fixtureStatus = validateFixtureStatus(match),
            entropyUncertainty = roundTo(clamp(entropy, 0.0, 1.0), 3)
        )
    }

    fun predictMatch(
        match: EngineMatch,
        history: List<EngineMatch>,
        params: ModelParameters = ModelParameters(),
        precomputedElo: Map<String, Double>? = null
    ): PredictionOutput {
        // Strict anti-leakage barrier: only verified completed matches strictly BEFORE match kickoff
        val index = TeamHistoryIndex()
        val prior = ArrayList<EngineMatch>()
        for (m in history) {
            if (isCompletedVerifiedFixture(m) && m.kickoffEpochMs < match.kickoffEpochMs) {
                index.addCompletedMatch(m)
                if (precomputedElo == null) prior.add(m)
            }
        }
        val eloMap = precomputedElo ?: computeChronologicalEloMap(prior, params)
        return predictMatchWithIndex(match, index, params, eloMap)
    }

    fun predictMatchesBatch(
        targets: List<EngineMatch>,
        completedHistory: List<EngineMatch>,
        params: ModelParameters = ModelParameters(),
        precomputedElo: Map<String, Double>? = null
    ): List<PredictionOutput> {
        if (targets.isEmpty()) return emptyList()
        val index = TeamHistoryIndex()
        val verified = ArrayList<EngineMatch>(completedHistory.size)
        for (m in completedHistory) {
            if (isCompletedVerifiedFixture(m)) {
                index.addCompletedMatch(m)
                if (precomputedElo == null) verified.add(m)
            }
        }
        val eloMap = precomputedElo ?: computeChronologicalEloMap(verified, params)
        return targets.map { predictMatchWithIndex(it, index, params, eloMap) }
    }

    fun analyzeOddsEdge(
        pred: PredictionOutput,
        homeOdds: Double,
        drawOdds: Double,
        awayOdds: Double
    ): OddsEdgeOutput {
        val sH = max(1.01, homeOdds)
        val sD = max(1.01, drawOdds)
        val sA = max(1.01, awayOdds)
        val impSum = (1.0 / sH) + (1.0 / sD) + (1.0 / sA)
        val (fairH, fairD, fairA) = normalizeProbabilityTriple(1.0 / sH, 1.0 / sD, 1.0 / sA)

        val eH = (pred.homeWinProb - fairH) * 100.0
        val eD = (pred.drawProb - fairD) * 100.0
        val eA = (pred.awayWinProb - fairA) * 100.0

        val best = listOf(
            Triple("H", eH, Pair(pred.homeWinProb, sH)),
            Triple("D", eD, Pair(pred.drawProb, sD)),
            Triple("A", eA, Pair(pred.awayWinProb, sA))
        ).maxBy { it.second }

        val b = best.third.second - 1.0
        val fullKelly = if (b > 0) max(0.0, (b * best.third.first - (1.0 - best.third.first)) / b) else 0.0

        return OddsEdgeOutput(
            overroundPct = roundTo((impSum - 1.0) * 100.0, 2),
            fairHomeProb = fairH,
            fairDrawProb = fairD,
            fairAwayProb = fairA,
            homeEdgePct = roundTo(eH, 2),
            drawEdgePct = roundTo(eD, 2),
            awayEdgePct = roundTo(eA, 2),
            bestSide = if (best.second > 1.5) best.first else "NONE",
            bestEdgePct = roundTo(best.second, 2),
            quarterKellyPct = roundTo(clamp(fullKelly * 0.25 * 100.0, 0.0, 10.0), 2)
        )
    }

    private fun outcomeIndex(hs: Int, asVal: Int): Int = when {
        hs > asVal -> 0
        hs == asVal -> 1
        else -> 2
    }

    private fun outcomeIndex(o: MostLikelyOutcome): Int = when (o) {
        MostLikelyOutcome.HOME_WIN -> 0
        MostLikelyOutcome.DRAW -> 1
        MostLikelyOutcome.AWAY_WIN -> 2
    }

    private fun computeMacroF1(matrix: Array<IntArray>): Double {
        var sumF1 = 0.0
        for (c in 0..2) {
            val tp = matrix[c][c].toDouble()
            var fp = 0.0
            var fn = 0.0
            for (i in 0..2) {
                if (i != c) {
                    fp += matrix[i][c]
                    fn += matrix[c][i]
                }
            }
            val denom = 2.0 * tp + fp + fn
            sumF1 += if (denom > 0.0) (2.0 * tp) / denom else 0.0
        }
        return roundTo(sumF1 / 3.0, 4)
    }

    private fun evaluateRecords(
        modelVersion: String,
        samples: List<Pair<Triple<Double, Double, Double>, Int>>
    ): EvaluationSummary {
        if (samples.isEmpty()) return EvaluationSummary(modelVersion, 0, 0.0, 0.0, 0.0)
        val matrix = Array(3) { IntArray(3) }
        var hits = 0
        var logLossSum = 0.0
        var brierSum = 0.0
        val binPred = DoubleArray(5)
        val binHit = DoubleArray(5)
        val binCnt = IntArray(5)

        for ((probs, actualIdx) in samples) {
            val (h, d, a) = probs
            val (predOutcome, maxProb) = deriveMostLikelyOutcome(h, d, a)
            val predIdx = outcomeIndex(predOutcome)
            matrix[actualIdx][predIdx] += 1
            if (predIdx == actualIdx) hits++

            val pActual = when (actualIdx) {
                0 -> h
                1 -> d
                else -> a
            }
            logLossSum += -ln(clamp(pActual, 1e-6, 1.0 - 1e-6))
            val o0 = if (actualIdx == 0) 1.0 else 0.0
            val o1 = if (actualIdx == 1) 1.0 else 0.0
            val o2 = if (actualIdx == 2) 1.0 else 0.0
            brierSum += (h - o0).pow(2) + (d - o1).pow(2) + (a - o2).pow(2)

            val bin = min(4, max(0, ((maxProb - 0.30) / 0.14).toInt()))
            binPred[bin] += maxProb
            binHit[bin] += if (predIdx == actualIdx) 1.0 else 0.0
            binCnt[bin] += 1
        }
        val n = samples.size
        var ece = 0.0
        for (b in 0..4) {
            if (binCnt[b] > 0) {
                ece += (binCnt[b].toDouble() / n) * abs((binHit[b] / binCnt[b]) - (binPred[b] / binCnt[b]))
            }
        }
        return EvaluationSummary(
            modelVersion = modelVersion,
            matchesEvaluated = n,
            accuracy = roundTo(hits.toDouble() / n, 4),
            logLoss = roundTo(logLossSum / n, 4),
            brierScore = roundTo(brierSum / n, 4),
            macroF1 = computeMacroF1(matrix),
            calibrationError = roundTo(ece, 4),
            confusionMatrix = matrix.map { it.toList() }
        )
    }

    fun evaluateChronological(
        matches: List<EngineMatch>,
        params: ModelParameters,
        warmupCount: Int = 10
    ): EvaluationSummary {
        val completed = matches
            .filter { isCompletedVerifiedFixture(it) }
            .sortedBy { it.kickoffEpochMs }

        if (completed.size <= warmupCount) {
            return EvaluationSummary(params.version, 0, 0.0, 0.0, 0.0)
        }

        val elo = HashMap<String, Double>(256)
        val index = TeamHistoryIndex()
        val records = ArrayList<Pair<Triple<Double, Double, Double>, Int>>(completed.size)

        for (i in completed.indices) {
            val m = completed[i]
            val hs = m.homeScore ?: 0
            val asVal = m.awayScore ?: 0
            if (i >= warmupCount) {
                val pred = predictMatchWithIndex(m, index, params, elo)
                records.add(
                    Triple(pred.homeWinProb, pred.drawProb, pred.awayWinProb) to outcomeIndex(hs, asVal)
                )
            }
            index.addCompletedMatch(m)
            updateEloInPlace(elo, m, params.homeAdvantageElo)
        }

        return evaluateRecords(params.version, records)
    }

    /**
     * Strict out-of-sample chronological Train (50%) -> Validation (20%) -> Holdout Test (30%) benchmark.
     * Uses incremental chronological indexing to evaluate in O(N) time without target leakage.
     */
    fun evaluateHoldoutSuite(
        matches: List<EngineMatch>,
        championParams: ModelParameters = ModelParameters()
    ): SplitEvaluationReport {
        val completed = matches
            .filter { isCompletedVerifiedFixture(it) }
            .sortedBy { it.kickoffEpochMs }

        if (completed.size < 20) {
            val empty = EvaluationSummary("insufficient", 0, 0.0, 0.0, 0.0)
            return SplitEvaluationReport(0, 0, 0, empty, empty, empty, empty)
        }

        val trainEnd = max(8, (completed.size * 0.50).toInt())
        val valEnd = max(trainEnd + 3, (completed.size * 0.70).toInt())
        val testCount = completed.size - valEnd

        val counts = IntArray(3)
        val index = TeamHistoryIndex()
        val poissonParams = ModelParameters(
            version = "v1.0-poisson-base",
            rho = 0.0,
            eloBlendWeight = 0.0
        )
        val eloPoisson = HashMap<String, Double>(256)
        val eloChamp = HashMap<String, Double>(256)

        for (i in 0 until valEnd) {
            val m = completed[i]
            counts[outcomeIndex(m.homeScore ?: 0, m.awayScore ?: 0)]++
            index.addCompletedMatch(m)
            updateEloInPlace(eloChamp, m, championParams.homeAdvantageElo)
        }

        val majorityIdx = (0..2).maxBy { counts[it] }
        val majTriple = when (majorityIdx) {
            0 -> Triple(0.98, 0.01, 0.01)
            1 -> Triple(0.01, 0.98, 0.01)
            else -> Triple(0.01, 0.01, 0.98)
        }
        val histTriple = normalizeProbabilityTriple(
            counts[0].toDouble(),
            counts[1].toDouble(),
            counts[2].toDouble()
        )

        val majRecords = ArrayList<Pair<Triple<Double, Double, Double>, Int>>(testCount)
        val histRecords = ArrayList<Pair<Triple<Double, Double, Double>, Int>>(testCount)
        val poissonRecords = ArrayList<Pair<Triple<Double, Double, Double>, Int>>(testCount)
        val champRecords = ArrayList<Pair<Triple<Double, Double, Double>, Int>>(testCount)

        for (i in valEnd until completed.size) {
            val m = completed[i]
            val hs = m.homeScore ?: 0
            val asVal = m.awayScore ?: 0
            val actual = outcomeIndex(hs, asVal)

            majRecords.add(majTriple to actual)
            histRecords.add(histTriple to actual)

            val pPred = predictMatchWithIndex(m, index, poissonParams, eloPoisson)
            poissonRecords.add(Triple(pPred.homeWinProb, pPred.drawProb, pPred.awayWinProb) to actual)

            val cPred = predictMatchWithIndex(m, index, championParams, eloChamp)
            champRecords.add(Triple(cPred.homeWinProb, cPred.drawProb, cPred.awayWinProb) to actual)

            // Sequential walk-forward updates strictly AFTER predicting m
            index.addCompletedMatch(m)
            updateEloInPlace(eloChamp, m, championParams.homeAdvantageElo)
        }

        return SplitEvaluationReport(
            trainCount = trainEnd,
            valCount = valEnd - trainEnd,
            testCount = testCount,
            majorityBaseline = evaluateRecords("baseline-majority-class", majRecords),
            historicalBaseline = evaluateRecords("baseline-historical-freq", histRecords),
            poissonBaseline = evaluateRecords("v1.0-poisson-base", poissonRecords),
            championModel = evaluateRecords(championParams.version, champRecords)
        )
    }
}
