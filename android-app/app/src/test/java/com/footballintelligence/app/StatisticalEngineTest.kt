package com.footballintelligence.app

import com.footballintelligence.app.engine.EngineMatch
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.StatisticalEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs

class StatisticalEngineTest {

    private fun sampleMatches(): List<EngineMatch> {
        val teams = listOf("A", "B", "C", "D", "E")
        val list = mutableListOf<EngineMatch>()
        var idx = 1
        for (round in 0 until 4) {
            for (i in teams.indices) {
                for (j in i + 1 until teams.size) {
                    val h = if (round % 2 == 0) teams[i] else teams[j]
                    val a = if (round % 2 == 0) teams[j] else teams[i]
                    val hs = if (teams.indexOf(h) < teams.indexOf(a)) 2 else 1
                    val asVal = if (teams.indexOf(a) < teams.indexOf(h)) 2 else 1
                    list.add(
                        EngineMatch(
                            id = "m-$idx",
                            leagueId = "eng.1",
                            kickoffEpochMs = 1_700_000_000_000L + idx * 86_400_000L,
                            status = "completed",
                            homeTeamId = h,
                            homeTeamName = "Team $h",
                            awayTeamId = a,
                            awayTeamName = "Team $a",
                            homeScore = hs,
                            awayScore = asVal,
                            sourceName = "UnitTest",
                            validationStatus = "verified"
                        )
                    )
                    idx++
                }
            }
        }
        return list
    }

    @Test
    fun probabilitiesSumToOneAndRespectStrength() {
        val history = sampleMatches()
        val upcoming = EngineMatch(
            id = "u-1",
            leagueId = "eng.1",
            kickoffEpochMs = 1_710_000_000_000L,
            status = "scheduled",
            homeTeamId = "A",
            homeTeamName = "Team A",
            awayTeamId = "E",
            awayTeamName = "Team E",
            homeScore = null,
            awayScore = null,
            sourceName = "UnitTest",
            validationStatus = "verified"
        )
        val pred = StatisticalEngine.predictMatch(upcoming, history)
        val sum = pred.homeWinProb + pred.drawProb + pred.awayWinProb
        assertTrue(abs(sum - 1.0) < 0.002)
        assertTrue(pred.homeWinProb > pred.awayWinProb)
    }

    @Test
    fun insufficientDataIsExplicitlyFlagged() {
        val upcoming = EngineMatch(
            id = "u-2",
            leagueId = "eng.1",
            kickoffEpochMs = 1_710_000_000_000L,
            status = "scheduled",
            homeTeamId = "X",
            homeTeamName = "Team X",
            awayTeamId = "Y",
            awayTeamName = "Team Y",
            homeScore = null,
            awayScore = null,
            sourceName = "UnitTest",
            validationStatus = "partial"
        )
        val pred = StatisticalEngine.predictMatch(upcoming, emptyList())
        assertEquals("insufficient", pred.dataQuality)
    }

    @Test
    fun chronologicalBacktestProducesValidScores() {
        val history = sampleMatches()
        val summary = StatisticalEngine.evaluateChronological(history, ModelParameters(), warmupCount = 8)
        assertTrue(summary.matchesEvaluated > 10)
        assertTrue(summary.logLoss > 0.0)
        assertTrue(summary.brierScore >= 0.0)
    }

    @Test
    fun oddsEdgeCalculatorRemovesOverround() {
        val pred = StatisticalEngine.predictMatch(
            EngineMatch("u-3", "eng.1", 1_710_000_000_000L, "scheduled", "A", "A", "E", "E", null, null, "T", "verified"),
            sampleMatches()
        )
        val edge = StatisticalEngine.analyzeOddsEdge(pred, 1.90, 3.50, 4.10)
        assertTrue(edge.overroundPct > 0.0)
        val fairSum = edge.fairHomeProb + edge.fairDrawProb + edge.fairAwayProb
        assertTrue(abs(fairSum - 1.0) < 0.002)
    }
}
