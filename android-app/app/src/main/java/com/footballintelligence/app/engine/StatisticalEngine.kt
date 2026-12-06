package com.footballintelligence.app.engine

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sqrt

data class EngineMatch(
    val id: String,
    val leagueId: String,
    val kickoffEpochMs: Long,
    val status: String, // "scheduled", "live", "completed"
    val homeTeamId: String,
    val homeTeamName: String,
    val awayTeamId: String,
    val awayTeamName: String,
    val homeScore: Int?,
    val awayScore: Int?,
    val sourceName: String,
    val validationStatus: String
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
    val brierScore: Double
)

object StatisticalEngine {

    private fun clamp(v: Double, lo: Double, hi: Double): Double = max(lo, min(hi, v))

    private fun normalizeTeamName(name: String): String =
        name.lowercase()
            .replace(Regex("\\b(fc|cf|afc|ssc|rc|sv|ac|as|1\\.|club)\\b"), " ")
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun canonicalTeamKey(leagueId: String, teamId: String, teamName: String): String {
        val norm = normalizeTeamName(teamName)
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

    fun computeChronologicalEloMap(
        completed: List<EngineMatch>,
        params: ModelParameters
    ): Map<String, Double> {
        val elo = mutableMapOf<String, Double>()
        val sorted = completed
            .filter { it.status == "completed" && it.homeScore != null && it.awayScore != null }
            .sortedBy { it.kickoffEpochMs }

        for (m in sorted) {
            val hKey = canonicalTeamKey(m.leagueId, m.homeTeamId, m.homeTeamName)
            val aKey = canonicalTeamKey(m.leagueId, m.awayTeamId, m.awayTeamName)
            val rH = elo[hKey] ?: elo[m.homeTeamId] ?: 1500.0
            val rA = elo[aKey] ?: elo[m.awayTeamId] ?: 1500.0
            val hs = m.homeScore ?: 0
            val asVal = m.awayScore ?: 0
            val expH = 1.0 / (1.0 + 10.0.pow((rA - (rH + params.homeAdvantageElo)) / 400.0))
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
        return elo
    }

    fun predictMatch(
        match: EngineMatch,
        history: List<EngineMatch>,
        params: ModelParameters = ModelParameters(),
        precomputedElo: Map<String, Double>? = null
    ): PredictionOutput {
        val prior = history
            .filter {
                it.status == "completed" &&
                    it.homeScore != null &&
                    it.awayScore != null &&
                    it.kickoffEpochMs < match.kickoffEpochMs
            }

        val eloMap = precomputedElo ?: computeChronologicalEloMap(prior, params)
        val leaguePool = prior.filter { it.leagueId == match.leagueId }.ifEmpty { prior }
        val baseGoalRate = if (leaguePool.isNotEmpty()) {
            val total = leaguePool.sumOf { (it.homeScore ?: 0) + (it.awayScore ?: 0) }
            clamp(total.toDouble() / (leaguePool.size * 2.0), 0.95, 2.0)
        } else 1.32

        fun sameTeam(mLeagueId: String, mTeamId: String, mTeamName: String, targetId: String, targetCanonKey: String, targetNorm: String): Boolean {
            if (mTeamId == targetId) return true
            if (mLeagueId != match.leagueId) return false
            if (canonicalTeamKey(mLeagueId, mTeamId, mTeamName) == targetCanonKey) return true
            val mNorm = normalizeTeamName(mTeamName)
            if (mNorm.isBlank() || targetNorm.isBlank()) return false
            return (mNorm.startsWith("$targetNorm ") || targetNorm.startsWith("$mNorm "))
        }

        fun teamRates(teamId: String, teamName: String): Triple<Double, Double, Int> {
            val targetNorm = normalizeTeamName(teamName)
            val targetCanon = canonicalTeamKey(match.leagueId, teamId, teamName)
            val teamMatches = prior.filter { m ->
                sameTeam(m.leagueId, m.homeTeamId, m.homeTeamName, teamId, targetCanon, targetNorm) ||
                    sameTeam(m.leagueId, m.awayTeamId, m.awayTeamName, teamId, targetCanon, targetNorm)
            }
            var wSum = 0.0
            var gfSum = 0.0
            var gaSum = 0.0
            val halfLife = max(7.0, params.timeDecayHalfLifeDays)
            for (m in teamMatches) {
                val ageDays = max(0.0, (match.kickoffEpochMs - m.kickoffEpochMs) / 86_400_000.0)
                val w = exp((-ln(2.0) * ageDays) / halfLife)
                val isHome = sameTeam(m.leagueId, m.homeTeamId, m.homeTeamName, teamId, targetCanon, targetNorm)
                gfSum += w * (if (isHome) m.homeScore ?: 0 else m.awayScore ?: 0)
                gaSum += w * (if (isHome) m.awayScore ?: 0 else m.homeScore ?: 0)
                wSum += w
            }
            val priorW = params.shrinkagePriorMatches
            val atk = clamp(((gfSum + priorW * baseGoalRate) / (wSum + priorW)) / baseGoalRate, 0.5, 2.1)
            val def = clamp(((gaSum + priorW * baseGoalRate) / (wSum + priorW)) / baseGoalRate, 0.5, 2.1)
            return Triple(atk, def, teamMatches.size)
        }

        val (hAtk, hDef, hCount) = teamRates(match.homeTeamId, match.homeTeamName)
        val (aAtk, aDef, aCount) = teamRates(match.awayTeamId, match.awayTeamName)

        val lambdaH = clamp(baseGoalRate * params.homeGoalBoost * hAtk * aDef, 0.25, 4.2)
        val lambdaA = clamp((baseGoalRate / sqrt(params.homeGoalBoost)) * aAtk * hDef, 0.20, 4.0)

        val scorelines = mutableListOf<ScorelineProb>()
        var pHome = 0.0
        var pDraw = 0.0
        var pAway = 0.0
        var over25 = 0.0
        var btts = 0.0
        var mass = 0.0

        val rawGrid = Array(8) { DoubleArray(8) }
        for (i in 0..7) {
            for (j in 0..7) {
                val p = poissonPmf(i, lambdaH) * poissonPmf(j, lambdaA) *
                    dixonColesTau(i, j, lambdaH, lambdaA, params.rho)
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
        val rH = (1.0 - wElo) * pHome + wElo * eloHome
        val rD = (1.0 - wElo) * pDraw + wElo * eloDraw
        val rA = (1.0 - wElo) * pAway + wElo * eloAway
        val sumR = rH + rD + rA

        val finalH = roundTo(rH / sumR, 4)
        val finalD = roundTo(rD / sumR, 4)
        val finalA = roundTo(max(0.0, 1.0 - finalH - finalD), 4)

        // First Half (1H) ~ 0.44 intensity
        var fhH = 0.0
        var fhD = 0.0
        var fhA = 0.0
        var fhMass = 0.0
        for (i in 0..4) {
            for (j in 0..4) {
                val p = poissonPmf(i, lambdaH * 0.44) * poissonPmf(j, lambdaA * 0.44)
                fhMass += p
                when {
                    i > j -> fhH += p
                    i == j -> fhD += p
                    else -> fhA += p
                }
            }
        }

        val entropy = -listOf(finalH, finalD, finalA)
            .map { max(1e-6, it) }
            .sumOf { it * ln(it) } / ln(3.0)

        val quality = when {
            hCount < 3 || aCount < 3 -> "insufficient"
            hCount >= 10 && aCount >= 10 -> "high"
            else -> "moderate"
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
            expectedHomeGoals = roundTo(lambdaH, 2),
            expectedAwayGoals = roundTo(lambdaA, 2),
            over25Prob = roundTo(over25, 4),
            bttsProb = roundTo(btts, 4),
            firstHalfHomeProb = roundTo(fhH / fhMass, 4),
            firstHalfDrawProb = roundTo(fhD / fhMass, 4),
            firstHalfAwayProb = roundTo(max(0.0, 1.0 - roundTo(fhH / fhMass, 4) - roundTo(fhD / fhMass, 4)), 4),
            topScorelines = scorelines.sortedByDescending { it.probability }.take(4),
            homeElo = hElo.roundToInt(),
            awayElo = aElo.roundToInt(),
            dataQuality = quality,
            entropyUncertainty = roundTo(clamp(entropy, 0.0, 1.0), 3)
        )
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
        val fairH = (1.0 / sH) / impSum
        val fairD = (1.0 / sD) / impSum
        val fairA = (1.0 / sA) / impSum

        val eH = (pred.homeWinProb - fairH) * 100.0
        val eD = (pred.drawProb - fairD) * 100.0
        val eA = (pred.awayWinProb - fairA) * 100.0

        val best = listOf(
            Triple("H", eH, Pair(pred.homeWinProb, sH)),
            Triple("D", eD, Pair(pred.drawWinProbFallback(pred), sD)),
            Triple("A", eA, Pair(pred.awayWinProb, sA))
        ).maxBy { it.second }

        val b = best.third.second - 1.0
        val fullKelly = if (b > 0) max(0.0, (b * best.third.first - (1.0 - best.third.first)) / b) else 0.0

        return OddsEdgeOutput(
            overroundPct = roundTo((impSum - 1.0) * 100.0, 2),
            fairHomeProb = roundTo(fairH, 4),
            fairDrawProb = roundTo(fairD, 4),
            fairAwayProb = roundTo(fairA, 4),
            homeEdgePct = roundTo(eH, 2),
            drawEdgePct = roundTo(eD, 2),
            awayEdgePct = roundTo(eA, 2),
            bestSide = if (best.second > 1.5) best.first else "NONE",
            bestEdgePct = roundTo(best.second, 2),
            quarterKellyPct = roundTo(clamp(fullKelly * 0.25 * 100.0, 0.0, 10.0), 2)
        )
    }

    private fun PredictionOutput.drawWinProbFallback(pred: PredictionOutput): Double = pred.drawProb

    fun evaluateChronological(
        matches: List<EngineMatch>,
        params: ModelParameters,
        warmupCount: Int = 10
    ): EvaluationSummary {
        val completed = matches
            .filter { it.status == "completed" && it.homeScore != null && it.awayScore != null }
            .sortedBy { it.kickoffEpochMs }

        if (completed.size <= warmupCount) {
            return EvaluationSummary(params.version, 0, 0.0, 0.0, 0.0)
        }

        val elo = mutableMapOf<String, Double>()
        var hits = 0
        var logLossSum = 0.0
        var brierSum = 0.0
        var evalCount = 0

        for (i in completed.indices) {
            val m = completed[i]
            if (i >= warmupCount) {
                val pred = predictMatch(m, completed.subList(0, i), params, elo)
                val hs = m.homeScore ?: 0
                val asVal = m.awayScore ?: 0
                val actual = when {
                    hs > asVal -> "H"
                    hs == asVal -> "D"
                    else -> "A"
                }
                val predicted = when {
                    pred.homeWinProb >= pred.drawProb && pred.homeWinProb >= pred.awayWinProb -> "H"
                    pred.awayWinProb >= pred.homeWinProb && pred.awayWinProb >= pred.drawProb -> "A"
                    else -> "D"
                }
                if (predicted == actual) hits++
                val pActual = when (actual) {
                    "H" -> pred.homeWinProb
                    "D" -> pred.drawProb
                    else -> pred.awayWinProb
                }
                logLossSum += -ln(clamp(pActual, 1e-6, 1.0 - 1e-6))
                val oH = if (actual == "H") 1.0 else 0.0
                val oD = if (actual == "D") 1.0 else 0.0
                val oA = if (actual == "A") 1.0 else 0.0
                brierSum += (pred.homeWinProb - oH).pow(2) +
                    (pred.drawProb - oD).pow(2) +
                    (pred.awayWinProb - oA).pow(2)
                evalCount++
            }
            // Update Elo strictly after predicting
            val rH = elo[m.homeTeamId] ?: 1500.0
            val rA = elo[m.awayTeamId] ?: 1500.0
            val hs = m.homeScore ?: 0
            val asVal = m.awayScore ?: 0
            val expH = 1.0 / (1.0 + 10.0.pow((rA - (rH + params.homeAdvantageElo)) / 400.0))
            val actualH = if (hs > asVal) 1.0 else if (hs == asVal) 0.5 else 0.0
            val diff = abs(hs - asVal)
            val mov = if (diff <= 1) 1.0 else ln((diff + 1).toDouble())
            val k = 24.0 * mov
            elo[m.homeTeamId] = rH + k * (actualH - expH)
            elo[m.awayTeamId] = rA + k * ((1.0 - actualH) - (1.0 - expH))
        }

        val n = max(1, evalCount)
        return EvaluationSummary(
            modelVersion = params.version,
            matchesEvaluated = evalCount,
            accuracy = roundTo(hits.toDouble() / n, 4),
            logLoss = roundTo(logLossSum / n, 4),
            brierScore = roundTo(brierSum / n, 4)
        )
    }
}
