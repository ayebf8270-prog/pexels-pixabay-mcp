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
    val authoritativeStatus: CanonicalFixtureStatus = StatisticalEngine.fromLegacyStatus(status),
    val liveMinute: Int? = null,
    val livePeriod: String? = null
)

data class EngineStanding(
    val teamId: String,
    val leagueId: String,
    val rank: Int,
    val teamName: String,
    val played: Int,
    val goalDiff: Int,
    val points: Int
)

data class ModelParameters(
    val version: String = "v1.4-elo-coupled-dc",
    val rho: Double = -0.11,
    val homeAdvantageElo: Double = 40.0,
    val homeGoalBoost: Double = 1.08,
    val eloBlendWeight: Double = 0.45,
    val timeDecayHalfLifeDays: Double = 150.0,
    val shrinkagePriorMatches: Double = 7.0,
    val eloKFactor: Double = 22.0,
    val eloLambdaGamma: Double = 0.35,
    val opponentAdjustAlpha: Double = 0.55,
    val venueSplitWeight: Double = 0.25,
    val offseasonEloRetention: Double = 0.85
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
    val entropyUncertainty: Double,
    val isLiveAdjusted: Boolean = false,
    val liveHomeScore: Int? = null,
    val liveAwayScore: Int? = null,
    val liveMinute: Int? = null,
    val livePeriod: String? = null,
    val preMatchHomeProb: Double? = null,
    val preMatchDrawProb: Double? = null,
    val preMatchAwayProb: Double? = null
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
 * Tracks league home/away scoring baselines and cross-competition canonical club matches.
 */
private class TeamHistoryIndex {
    // leagueId -> intArrayOf(matchCount, homeGoals, awayGoals)
    private val leagueGoals = HashMap<String, IntArray>()
    private var globalMatches = 0
    private var globalHomeGoals = 0
    private var globalAwayGoals = 0

    // normClub -> list of completed matches across competitions (so UCL + domestic share club form/Elo)
    private val byClubKey = HashMap<String, MutableList<EngineMatch>>()
    // teamId -> list of completed matches involving that teamId
    private val byTeamId = HashMap<String, MutableList<EngineMatch>>()
    // all canonical club keys seen across competitions
    private val allClubKeys = HashSet<String>(256)

    fun addCompletedMatch(m: EngineMatch) {
        val hs = m.homeScore ?: 0
        val asVal = m.awayScore ?: 0
        val prev = leagueGoals[m.leagueId]
        if (prev == null) {
            leagueGoals[m.leagueId] = intArrayOf(1, hs, asVal)
        } else {
            prev[0] += 1
            prev[1] += hs
            prev[2] += asVal
        }
        globalMatches++
        globalHomeGoals += hs
        globalAwayGoals += asVal

        val hNorm = StatisticalEngine.normalizeClubKey(m.homeTeamName)
        val aNorm = StatisticalEngine.normalizeClubKey(m.awayTeamName)

        if (hNorm.isNotBlank()) {
            allClubKeys.add(hNorm)
            byClubKey.getOrPut(hNorm) { ArrayList() }.add(m)
        }
        if (aNorm.isNotBlank()) {
            allClubKeys.add(aNorm)
            if (aNorm != hNorm) {
                byClubKey.getOrPut(aNorm) { ArrayList() }.add(m)
            }
        }
        byTeamId.getOrPut(m.homeTeamId) { ArrayList() }.add(m)
        if (m.awayTeamId != m.homeTeamId) {
            byTeamId.getOrPut(m.awayTeamId) { ArrayList() }.add(m)
        }
    }

    fun baseHomeAwayGoals(leagueId: String): Pair<Double, Double> {
        val lg = leagueGoals[leagueId]
        val (count, hTotal, aTotal) = if (lg != null && lg[0] >= 15) {
            Triple(lg[0], lg[1], lg[2])
        } else if (globalMatches > 0) {
            Triple(globalMatches, globalHomeGoals, globalAwayGoals)
        } else {
            return 1.48 to 1.18
        }
        val baseH = max(0.9, min(2.1, hTotal.toDouble() / count))
        val baseA = max(0.7, min(1.8, aTotal.toDouble() / count))
        return baseH to baseA
    }

    fun collectTeamMatches(teamId: String, teamName: String, beforeKickoffMs: Long): List<EngineMatch> {
        val targetNorm = StatisticalEngine.normalizeClubKey(teamName)
        val seenIds = HashSet<String>(48)
        val out = ArrayList<EngineMatch>(48)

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
            appendList(byClubKey[targetNorm])
            for (k in allClubKeys) {
                if (k != targetNorm && StatisticalEngine.clubsMatch(k, targetNorm)) {
                    appendList(byClubKey[k])
                }
            }
        }
        out.sortByDescending { it.kickoffEpochMs }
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
    private val REGEX_DE_CITY = Regex("\\s+de\\s+(madrid|barcelona|vigo)$")
    private val REGEX_CLUB_SUFFIXES = Regex(
        "\\b(fc|cf|cfc|bc|afc|sc|ac|as|ss|us|ud|sd|rc|rcd|cd|ca|sv|tsv|vfl|vfb|fsv|bsc|ogc|osc|aj|tsg|acf|sco|es|kv|sk|fk|pae|stade|olympique|real|sporting|club|calcio|balompie|futbol|alsace|1|04|05|07|29|1899|1901|1907|1909|1913)\\b"
    )

    private val clubKeyCache = ConcurrentHashMap<String, String>(256)

    private val CLUB_ALIASES = mapOf(
        // England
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
        "leeds" to "leeds united",
        "leicester" to "leicester city",
        "ipswich" to "ipswich town",
        "bournemouth" to "afc bournemouth",
        "afc bournemouth" to "afc bournemouth",
        "sheffield utd" to "sheffield united",
        "sheff utd" to "sheffield united",

        // Italy
        "inter" to "internazionale",
        "inter milan" to "internazionale",
        "internazionale milano" to "internazionale",
        "ac milan" to "milan",
        "as roma" to "roma",
        "ss lazio" to "lazio",
        "hellas verona" to "verona",
        "us lecce" to "lecce",
        "us sassuolo calcio" to "sassuolo",
        "sassuolo calcio" to "sassuolo",
        "udinese calcio" to "udinese",
        "acf fiorentina" to "fiorentina",
        "parma calcio 1913" to "parma",
        "parma calcio" to "parma",
        "como 1907" to "como",
        "genoa cfc" to "genoa",
        "bologna 1909" to "bologna",
        "atalanta bc" to "atalanta",
        "ssc napoli" to "napoli",

        // Germany
        "bayern" to "bayern munich",
        "bayern munchen" to "bayern munich",
        "fc bayern munchen" to "bayern munich",
        "bayer leverkusen" to "bayer 04 leverkusen",
        "bayer 04 leverkusen" to "bayer 04 leverkusen",
        "leverkusen" to "bayer 04 leverkusen",
        "borussia dortmund" to "dortmund",
        "bvb" to "dortmund",
        "rb leipzig" to "leipzig",
        "eintracht frankfurt" to "frankfurt",
        "werder bremen" to "bremen",
        "sv werder bremen" to "bremen",
        "borussia monchengladbach" to "monchengladbach",
        "m gladbach" to "monchengladbach",
        "mainz" to "mainz",
        "mainz 05" to "mainz",
        "1 fsv mainz 05" to "mainz",
        "1 fc koln" to "cologne",
        "fc koln" to "cologne",
        "koln" to "cologne",
        "fc cologne" to "cologne",
        "cologne" to "cologne",
        "tsg hoffenheim" to "hoffenheim",
        "tsg 1899 hoffenheim" to "hoffenheim",
        "1899 hoffenheim" to "hoffenheim",
        "sv 07 elversberg" to "elversberg",
        "sv elversberg" to "elversberg",
        "hamburger" to "hamburg",
        "hamburger sv" to "hamburg",
        "hamburg sv" to "hamburg",
        "st pauli" to "pauli",
        "fc schalke 04" to "schalke",
        "schalke 04" to "schalke",
        "1 fc union berlin" to "union berlin",

        // France
        "psg" to "paris saint germain",
        "paris sg" to "paris saint germain",
        "olympique lyonnais" to "lyon",
        "olympique marseille" to "marseille",
        "olympique de marseille" to "marseille",
        "stade rennais" to "rennes",
        "rennais" to "rennes",
        "stade rennais 1901" to "rennes",
        "stade rennais fc 1901" to "rennes",
        "stade brestois" to "brest",
        "stade brestois 29" to "brest",
        "brestois" to "brest",
        "brestois 29" to "brest",
        "racing club de lens" to "lens",
        "racing lens" to "lens",
        "rc lens" to "lens",
        "angers sco" to "angers",
        "es troyes ac" to "troyes",
        "rc strasbourg alsace" to "strasbourg",
        "strasbourg alsace" to "strasbourg",
        "le havre ac" to "le havre",
        "aj auxerre" to "auxerre",
        "lille osc" to "lille",

        // Spain
        "atletico madrid" to "atletico de madrid",
        "atleti" to "atletico de madrid",
        "club atletico de madrid" to "atletico de madrid",
        "athletic bilbao" to "athletic club",
        "athletic" to "athletic club",
        "real betis" to "betis",
        "real betis balompie" to "betis",
        "celta vigo" to "celta de vigo",
        "rc celta de vigo" to "celta de vigo",
        "deportivo alaves" to "alaves",
        "rcd espanyol de barcelona" to "espanyol",
        "espanyol de barcelona" to "espanyol",
        "rayo vallecano de madrid" to "rayo vallecano",
        "levante ud" to "levante",
        "real racing club de santander" to "racing santander",
        "racing club de santander" to "racing santander",
        "racing de santander" to "racing santander",
        "rc deportivo la coruna" to "deportivo la coruna",
        "real sociedad de futbol" to "sociedad",

        // Europe
        "sporting clube de portugal" to "sporting cp",
        "sporting cp" to "sporting cp",
        "sporting lisbon" to "sporting cp",
        "club brugge kv" to "club brugge",
        "club brugge" to "club brugge",
        "galatasaray sk" to "galatasaray",
        "fenerbahce sk" to "fenerbahce",
        "fk shakhtar donetsk" to "shakhtar donetsk",
        "fk bodo glimt" to "bodo glimt",
        "sk slavia praha" to "slavia prague",
        "slavia praha" to "slavia prague",
        "psv" to "psv eindhoven",
        "sk slovan bratislava" to "slovan bratislava",
        "pae aek" to "aek athens"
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
            CLUB_ALIASES[cleaned] ?: run {
                val withoutDe = cleaned.replace(REGEX_DE_CITY, "").trim()
                CLUB_ALIASES[withoutDe] ?: cleaned.ifBlank { rawAlpha }
            }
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

    private fun canonicalClubKey(teamId: String, teamName: String): String {
        val norm = normalizeClubKey(teamName)
        return norm.ifBlank { teamId }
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

    private fun updateEloInPlace(
        elo: MutableMap<String, Double>,
        lastPlayedMs: MutableMap<String, Long>,
        m: EngineMatch,
        params: ModelParameters
    ) {
        val hKey = canonicalClubKey(m.homeTeamId, m.homeTeamName)
        val aKey = canonicalClubKey(m.awayTeamId, m.awayTeamName)
        var rH = elo[hKey] ?: elo["${m.leagueId}:$hKey"] ?: elo[m.homeTeamId] ?: 1500.0
        var rA = elo[aKey] ?: elo["${m.leagueId}:$aKey"] ?: elo[m.awayTeamId] ?: 1500.0

        val retention = params.offseasonEloRetention
        if (retention < 1.0) {
            val lpH = lastPlayedMs[hKey]
            if (lpH != null && m.kickoffEpochMs - lpH > 40L * 86_400_000L) {
                rH = 1500.0 + (rH - 1500.0) * retention
            }
            val lpA = lastPlayedMs[aKey]
            if (lpA != null && m.kickoffEpochMs - lpA > 40L * 86_400_000L) {
                rA = 1500.0 + (rA - 1500.0) * retention
            }
        }

        val hs = m.homeScore ?: 0
        val asVal = m.awayScore ?: 0
        val expH = 1.0 / (1.0 + 10.0.pow((rA - (rH + params.homeAdvantageElo)) / 400.0))
        val actualH = when {
            hs > asVal -> 1.0
            hs == asVal -> 0.5
            else -> 0.0
        }
        val diff = abs(hs - asVal)
        val mov = if (diff <= 1) {
            1.0
        } else {
            val winnerDiff = if (hs > asVal) rH - rA else rA - rH
            ln((diff + 1).toDouble()) * (2.2 / (winnerDiff * 0.001 + 2.2))
        }
        val k = params.eloKFactor * mov
        val nextH = rH + k * (actualH - expH)
        val nextA = rA + k * ((1.0 - actualH) - (1.0 - expH))
        elo[hKey] = nextH
        elo["${m.leagueId}:$hKey"] = nextH
        elo[m.homeTeamId] = nextH
        elo[aKey] = nextA
        elo["${m.leagueId}:$aKey"] = nextA
        elo[m.awayTeamId] = nextA
        lastPlayedMs[hKey] = m.kickoffEpochMs
        lastPlayedMs[aKey] = m.kickoffEpochMs
    }

    fun computeChronologicalEloMap(
        completed: List<EngineMatch>,
        params: ModelParameters
    ): Map<String, Double> {
        val elo = HashMap<String, Double>(256)
        val lastPlayedMs = HashMap<String, Long>(256)
        val sorted = completed
            .filter { isCompletedVerifiedFixture(it) }
            .sortedBy { it.kickoffEpochMs }

        for (m in sorted) {
            updateEloInPlace(elo, lastPlayedMs, m, params)
        }
        return elo
    }

    private fun isSameClubIdentity(
        mTeamId: String,
        mTeamName: String,
        targetId: String,
        targetClubKey: String
    ): Boolean {
        if (mTeamId == targetId) return true
        val mKey = canonicalClubKey(mTeamId, mTeamName)
        return mKey == targetClubKey || clubsMatch(mKey, targetClubKey)
    }

    private fun resolveStandingsAnchoredElo(
        eloRating: Double,
        priorMatchesCount: Int,
        teamId: String,
        teamName: String,
        leagueId: String,
        standings: List<EngineStanding>
    ): Double {
        if (standings.isEmpty()) return eloRating
        val clubKey = normalizeClubKey(teamName)
        val row = standings.firstOrNull { s ->
            s.leagueId == leagueId &&
                (s.teamId == teamId || (clubKey.isNotBlank() && normalizeClubKey(s.teamName) == clubKey))
        } ?: return eloRating
        if (row.played < 3) return eloRating
        val ppg = row.points.toDouble() / row.played
        val gdPg = row.goalDiff.toDouble() / row.played
        val tableElo = clamp(1500.0 + (ppg - 1.37) * 165.0 + gdPg * 65.0, 1280.0, 1820.0)
        val tableWeight = clamp((24.0 - priorMatchesCount) / 36.0, 0.08, 0.55)
        return ((1.0 - tableWeight) * eloRating + tableWeight * tableElo).roundToInt().toDouble()
    }

    private data class TeamStrengthSummary(
        val overallAtk: Double,
        val overallDef: Double,
        val homeAtk: Double,
        val homeDef: Double,
        val awayAtk: Double,
        val awayDef: Double,
        val restDays: Double?,
        val matchCount: Int
    )

    private fun predictMatchWithIndex(
        match: EngineMatch,
        index: TeamHistoryIndex,
        params: ModelParameters,
        eloMap: Map<String, Double>,
        standings: List<EngineStanding> = emptyList()
    ): PredictionOutput {
        val (baseHomeGoals, baseAwayGoals) = index.baseHomeAwayGoals(match.leagueId)
        val leagueAvgGoals = (baseHomeGoals + baseAwayGoals) / 2.0
        val halfLife = max(7.0, params.timeDecayHalfLifeDays)
        val oppAlpha = params.opponentAdjustAlpha
        val priorW = params.shrinkagePriorMatches

        fun computeRates(teamId: String, teamName: String): TeamStrengthSummary {
            val targetClub = canonicalClubKey(teamId, teamName)
            val candidates = index.collectTeamMatches(teamId, teamName, match.kickoffEpochMs)
            val teamMatches = ArrayList<Pair<EngineMatch, Boolean>>(candidates.size)
            for (idx in candidates.indices) {
                val m = candidates[idx]
                val isHome = isSameClubIdentity(m.homeTeamId, m.homeTeamName, teamId, targetClub)
                val isAway = !isHome && isSameClubIdentity(m.awayTeamId, m.awayTeamName, teamId, targetClub)
                if (isHome || isAway) teamMatches.add(m to isHome)
            }

            fun weightedPair(subset: List<Pair<EngineMatch, Boolean>>, denom: Double): Pair<Double, Double> {
                var wSum = 0.0
                var gfSum = 0.0
                var gaSum = 0.0
                val limit = min(subset.size, 38)
                for (k in 0 until limit) {
                    val (m, isHome) = subset[k]
                    val ageDays = max(0.0, (match.kickoffEpochMs - m.kickoffEpochMs) / 86_400_000.0)
                    val w = exp((-ln(2.0) * ageDays) / halfLife)
                    val oppId = if (isHome) m.awayTeamId else m.homeTeamId
                    val oppName = if (isHome) m.awayTeamName else m.homeTeamName
                    val oppClub = canonicalClubKey(oppId, oppName)
                    val oppElo = eloMap[oppClub] ?: eloMap["${m.leagueId}:$oppClub"] ?: eloMap[oppId] ?: 1500.0
                    val oppDiff = (oppElo - 1500.0) / 400.0
                    val rawGf = (if (isHome) m.homeScore ?: 0 else m.awayScore ?: 0).toDouble()
                    val rawGa = (if (isHome) m.awayScore ?: 0 else m.homeScore ?: 0).toDouble()
                    val adjGf = rawGf * (if (oppAlpha > 0.0) exp(oppAlpha * oppDiff) else 1.0)
                    val adjGa = rawGa * (if (oppAlpha > 0.0) exp(-oppAlpha * oppDiff) else 1.0)
                    gfSum += w * adjGf
                    gaSum += w * adjGa
                    wSum += w
                }
                val atk = clamp(((gfSum + priorW * denom) / (wSum + priorW)) / denom, 0.45, 2.2)
                val def = clamp(((gaSum + priorW * denom) / (wSum + priorW)) / denom, 0.45, 2.2)
                return atk to def
            }

            val overall = weightedPair(teamMatches, leagueAvgGoals)
            val homeSubset = teamMatches.filter { it.second }
            val awaySubset = teamMatches.filter { !it.second }
            val homeSplit = weightedPair(homeSubset, baseHomeGoals)
            val awaySplit = weightedPair(awaySubset, baseAwayGoals)
            val restDays = if (teamMatches.isNotEmpty()) {
                max(0.0, (match.kickoffEpochMs - teamMatches[0].first.kickoffEpochMs) / 86_400_000.0)
            } else null

            return TeamStrengthSummary(
                overallAtk = overall.first,
                overallDef = overall.second,
                homeAtk = homeSplit.first,
                homeDef = homeSplit.second,
                awayAtk = awaySplit.first,
                awayDef = awaySplit.second,
                restDays = restDays,
                matchCount = teamMatches.size
            )
        }

        val hStats = computeRates(match.homeTeamId, match.homeTeamName)
        val aStats = computeRates(match.awayTeamId, match.awayTeamName)

        val hClub = canonicalClubKey(match.homeTeamId, match.homeTeamName)
        val aClub = canonicalClubKey(match.awayTeamId, match.awayTeamName)
        val rawHElo = eloMap[hClub] ?: eloMap["${match.leagueId}:$hClub"] ?: eloMap[match.homeTeamId] ?: 1500.0
        val rawAElo = eloMap[aClub] ?: eloMap["${match.leagueId}:$aClub"] ?: eloMap[match.awayTeamId] ?: 1500.0

        val effHElo = resolveStandingsAnchoredElo(rawHElo, hStats.matchCount, match.homeTeamId, match.homeTeamName, match.leagueId, standings)
        val effAElo = resolveStandingsAnchoredElo(rawAElo, aStats.matchCount, match.awayTeamId, match.awayTeamName, match.leagueId, standings)

        val vW = clamp(params.venueSplitWeight, 0.0, 0.75)
        val homeAttack = vW * hStats.homeAtk + (1.0 - vW) * hStats.overallAtk
        val homeDefense = vW * hStats.homeDef + (1.0 - vW) * hStats.overallDef
        val awayAttack = vW * aStats.awayAtk + (1.0 - vW) * aStats.overallAtk
        val awayDefense = vW * aStats.awayDef + (1.0 - vW) * aStats.overallDef

        val homeRestFactor = if (hStats.restDays != null && hStats.restDays < 4.0) 0.96 else 1.0
        val awayRestFactor = if (aStats.restDays != null && aStats.restDays < 4.0) 0.96 else 1.0

        val eloDiff = effHElo + params.homeAdvantageElo - effAElo
        val eloLambdaRatio = exp(params.eloLambdaGamma * (eloDiff / 400.0))

        val lambdaH = clamp(baseHomeGoals * homeAttack * awayDefense * homeRestFactor * eloLambdaRatio, 0.25, 4.2)
        val lambdaA = clamp((baseAwayGoals * awayAttack * homeDefense * awayRestFactor) / eloLambdaRatio, 0.20, 4.0)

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

        val eloDraw = clamp(0.275 * exp(-(eloDiff * eloDiff) / (2.0 * 260.0 * 260.0)), 0.14, 0.31)
        val eloExp = 1.0 / (1.0 + 10.0.pow(-eloDiff / 400.0))
        val eloHome = (1.0 - eloDraw) * eloExp
        val eloAway = (1.0 - eloDraw) * (1.0 - eloExp)

        val wElo = clamp(params.eloBlendWeight, 0.0, 0.65)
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
            hStats.matchCount < 3 || aStats.matchCount < 3 -> "insufficient"
            hStats.matchCount >= 10 && aStats.matchCount >= 10 -> "high"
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
            homeElo = effHElo.roundToInt(),
            awayElo = effAElo.roundToInt(),
            dataQuality = quality,
            confidenceLabel = confidence,
            fixtureStatus = validateFixtureStatus(match),
            entropyUncertainty = roundTo(clamp(entropy, 0.0, 1.0), 3)
        )
    }

    fun estimateElapsedMinute(match: EngineMatch, nowMs: Long = System.currentTimeMillis()): Int {
        val mClock = match.liveMinute
        if (mClock != null && mClock > 0) {
            return mClock.coerceIn(1, 115)
        }
        if (match.livePeriod.equals("HT", ignoreCase = true)) {
            return 45
        }
        val elapsedMin = max(1, ((nowMs - match.kickoffEpochMs) / 60_000L).toInt())
        if (elapsedMin <= 45) return elapsedMin
        if (elapsedMin <= 62) return 45 // Typical halftime window
        return (elapsedMin - 16).coerceIn(46, 90)
    }

    /**
     * Bayesian in-play score-state update: conditions full-time probabilities on observed
     * live score (homeScore, awayScore) plus remaining-time Poisson goal intensity.
     */
    fun applyLiveInPlayEstimate(
        match: EngineMatch,
        preMatch: PredictionOutput,
        nowMs: Long = System.currentTimeMillis()
    ): PredictionOutput {
        val auth = validateFixtureStatus(match, nowMs)
        val gH = match.homeScore
        val gA = match.awayScore
        if (auth != CanonicalFixtureStatus.LIVE || gH == null || gA == null) {
            return preMatch
        }

        val minute = estimateElapsedMinute(match, nowMs)
        val remainingFrac = clamp((92.0 - minute) / 90.0, 0.02, 1.0)
        val remLambdaH = clamp(preMatch.expectedHomeGoals * remainingFrac, 0.02, 3.5)
        val remLambdaA = clamp(preMatch.expectedAwayGoals * remainingFrac, 0.02, 3.5)

        val pmfH = DoubleArray(7) { poissonPmf(it, remLambdaH) }
        val pmfA = DoubleArray(7) { poissonPmf(it, remLambdaA) }
        var pH = 0.0
        var pD = 0.0
        var pA = 0.0
        var over25 = 0.0
        var btts = 0.0
        val liveScores = ArrayList<ScorelineProb>(49)

        for (i in 0..6) {
            for (j in 0..6) {
                val p = pmfH[i] * pmfA[j]
                val finalHGoals = gH + i
                val finalAGoals = gA + j
                when {
                    finalHGoals > finalAGoals -> pH += p
                    finalHGoals == finalAGoals -> pD += p
                    else -> pA += p
                }
                if (finalHGoals + finalAGoals > 2.5) over25 += p
                if (finalHGoals >= 1 && finalAGoals >= 1) btts += p
                liveScores.add(ScorelineProb(finalHGoals, finalAGoals, roundTo(p, 4)))
            }
        }

        val (liveH, liveD, liveA) = normalizeProbabilityTriple(pH, pD, pA)
        val (mostLikely, mostLikelyProb) = deriveMostLikelyOutcome(liveH, liveD, liveA)
        val entropy = -(
            max(1e-6, liveH) * ln(max(1e-6, liveH)) +
                max(1e-6, liveD) * ln(max(1e-6, liveD)) +
                max(1e-6, liveA) * ln(max(1e-6, liveA))
            ) / ln(3.0)

        return preMatch.copy(
            homeWinProb = liveH,
            drawProb = liveD,
            awayWinProb = liveA,
            mostLikelyOutcome = mostLikely,
            mostLikelyProb = mostLikelyProb,
            expectedHomeGoals = roundTo(remLambdaH, 2),
            expectedAwayGoals = roundTo(remLambdaA, 2),
            over25Prob = roundTo(clamp(over25, 0.0, 1.0), 4),
            bttsProb = roundTo(clamp(btts, 0.0, 1.0), 4),
            topScorelines = liveScores.sortedByDescending { it.probability }.take(4),
            fixtureStatus = CanonicalFixtureStatus.LIVE,
            entropyUncertainty = roundTo(clamp(entropy, 0.0, 1.0), 3),
            isLiveAdjusted = true,
            liveHomeScore = gH,
            liveAwayScore = gA,
            liveMinute = minute,
            livePeriod = match.livePeriod,
            preMatchHomeProb = preMatch.homeWinProb,
            preMatchDrawProb = preMatch.drawProb,
            preMatchAwayProb = preMatch.awayWinProb
        )
    }

    fun predictMatch(
        match: EngineMatch,
        history: List<EngineMatch>,
        params: ModelParameters = ModelParameters(),
        precomputedElo: Map<String, Double>? = null,
        standings: List<EngineStanding> = emptyList()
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
        return predictMatchWithIndex(match, index, params, eloMap, standings)
    }

    fun predictMatchesBatch(
        targets: List<EngineMatch>,
        completedHistory: List<EngineMatch>,
        params: ModelParameters = ModelParameters(),
        precomputedElo: Map<String, Double>? = null,
        standings: List<EngineStanding> = emptyList()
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
        return targets.map { predictMatchWithIndex(it, index, params, eloMap, standings) }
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
        val lastPlayedMs = HashMap<String, Long>(256)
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
            updateEloInPlace(elo, lastPlayedMs, m, params)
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
            homeAdvantageElo = 50.0,
            homeGoalBoost = 1.12,
            eloBlendWeight = 0.0,
            timeDecayHalfLifeDays = 3650.0,
            shrinkagePriorMatches = 4.0,
            eloLambdaGamma = 0.0,
            opponentAdjustAlpha = 0.0,
            venueSplitWeight = 0.0,
            offseasonEloRetention = 1.0
        )
        val eloPoisson = HashMap<String, Double>(256)
        val eloChamp = HashMap<String, Double>(256)
        val lastPlayedChamp = HashMap<String, Long>(256)

        for (i in 0 until valEnd) {
            val m = completed[i]
            counts[outcomeIndex(m.homeScore ?: 0, m.awayScore ?: 0)]++
            index.addCompletedMatch(m)
            updateEloInPlace(eloChamp, lastPlayedChamp, m, championParams)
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
            updateEloInPlace(eloChamp, lastPlayedChamp, m, championParams)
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
