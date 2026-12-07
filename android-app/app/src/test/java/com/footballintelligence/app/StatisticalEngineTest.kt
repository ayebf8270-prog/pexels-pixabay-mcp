package com.footballintelligence.app

import com.footballintelligence.app.engine.CanonicalFixtureStatus
import com.footballintelligence.app.engine.EngineMatch
import com.footballintelligence.app.engine.EngineStanding
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.MostLikelyOutcome
import com.footballintelligence.app.engine.StatisticalEngine
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.roundToInt

class StatisticalEngineTest {

    private val nowMs = 1_796_569_200_000L // 2026-12-06T15:00:00Z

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
                            validationStatus = "verified",
                            authoritativeStatus = CanonicalFixtureStatus.FINISHED
                        )
                    )
                    idx++
                }
            }
        }
        return list
    }

    @Test
    fun probabilitiesSumExactlyToOneAndRespectStrength() {
        val history = sampleMatches()
        val upcoming = EngineMatch(
            id = "u-1",
            leagueId = "eng.1",
            kickoffEpochMs = nowMs + 7_200_000L,
            status = "scheduled",
            homeTeamId = "A",
            homeTeamName = "Team A",
            awayTeamId = "E",
            awayTeamName = "Team E",
            homeScore = null,
            awayScore = null,
            sourceName = "UnitTest",
            validationStatus = "verified",
            authoritativeStatus = CanonicalFixtureStatus.SCHEDULED
        )
        val pred = StatisticalEngine.predictMatch(upcoming, history)
        val sumBp = ((pred.homeWinProb + pred.drawProb + pred.awayWinProb) * 10_000.0).roundToInt()
        assertEquals(10_000, sumBp)
        assertTrue(pred.homeWinProb > pred.awayWinProb)
        assertEquals(MostLikelyOutcome.HOME_WIN, pred.mostLikelyOutcome)
    }

    @Test
    fun deriveMostLikelyOutcomeSelectsDrawWhenHighest() {
        val (outcome, prob) = StatisticalEngine.deriveMostLikelyOutcome(0.32, 0.37, 0.31)
        assertEquals(MostLikelyOutcome.DRAW, outcome)
        assertEquals(0.37, prob, 0.0001)
    }

    @Test
    fun fixtureValidationExcludesFinishedLivePostponedCancelledAndStale() {
        val finished = EngineMatch("f-1", "eng.1", nowMs - 7_200_000L, "completed", "A", "Arsenal", "B", "Chelsea", 2, 1, "T", "verified", CanonicalFixtureStatus.FINISHED)
        val live = EngineMatch("l-1", "eng.1", nowMs - 1_800_000L, "live", "A", "Everton", "B", "Fulham", 1, 1, "T", "partial", CanonicalFixtureStatus.LIVE)
        val postponed = EngineMatch("p-1", "eng.1", nowMs + 3_600_000L, "postponed", "A", "A", "B", "B", null, null, "T", "partial", CanonicalFixtureStatus.POSTPONED)
        val cancelled = EngineMatch("c-1", "eng.1", nowMs + 3_600_000L, "cancelled", "A", "A", "B", "B", null, null, "T", "partial", CanonicalFixtureStatus.CANCELLED)
        val staleScheduled = EngineMatch("s-1", "eng.1", nowMs - 2_400_000L, "scheduled", "A", "Arsenal", "B", "Chelsea", null, null, "T", "partial", CanonicalFixtureStatus.SCHEDULED)
        val validUpcoming = EngineMatch("u-1", "eng.1", nowMs + 3_600_000L, "timed", "A", "Arsenal", "B", "Chelsea", null, null, "T", "partial", CanonicalFixtureStatus.TIMED)

        assertFalse(StatisticalEngine.isUpcomingConfirmedFixture(finished, nowMs))
        assertFalse(StatisticalEngine.isUpcomingConfirmedFixture(live, nowMs))
        assertTrue(StatisticalEngine.isConfirmedLiveFixture(live, nowMs))
        assertFalse(StatisticalEngine.isUpcomingConfirmedFixture(postponed, nowMs))
        assertFalse(StatisticalEngine.isUpcomingConfirmedFixture(cancelled, nowMs))
        assertFalse(StatisticalEngine.isUpcomingConfirmedFixture(staleScheduled, nowMs))
        assertEquals(CanonicalFixtureStatus.UNKNOWN, StatisticalEngine.validateFixtureStatus(staleScheduled, nowMs))
        assertTrue(StatisticalEngine.isUpcomingConfirmedFixture(validUpcoming, nowMs))
    }

    @Test
    fun insufficientDataIsExplicitlyFlagged() {
        val upcoming = EngineMatch(
            id = "u-2",
            leagueId = "eng.1",
            kickoffEpochMs = nowMs + 7_200_000L,
            status = "scheduled",
            homeTeamId = "X",
            homeTeamName = "Team X",
            awayTeamId = "Y",
            awayTeamName = "Team Y",
            homeScore = null,
            awayScore = null,
            sourceName = "UnitTest",
            validationStatus = "partial",
            authoritativeStatus = CanonicalFixtureStatus.SCHEDULED
        )
        val pred = StatisticalEngine.predictMatch(upcoming, emptyList())
        assertEquals("insufficient", pred.dataQuality)
    }

    @Test
    fun holdoutSuiteEvaluatesBaselinesWithoutLeakage() {
        val history = sampleMatches()
        val suite = StatisticalEngine.evaluateHoldoutSuite(history, ModelParameters())
        assertTrue(suite.trainCount > 0)
        assertTrue(suite.valCount > 0)
        assertTrue(suite.testCount > 0)
        assertTrue(suite.championModel.logLoss > 0.0)
        assertEquals(suite.testCount, suite.championModel.confusionMatrix.flatten().sum())
    }

    @Test
    fun oddsEdgeCalculatorRemovesOverround() {
        val pred = StatisticalEngine.predictMatch(
            EngineMatch("u-3", "eng.1", nowMs + 7_200_000L, "scheduled", "A", "A", "E", "E", null, null, "T", "verified", CanonicalFixtureStatus.SCHEDULED),
            sampleMatches()
        )
        val edge = StatisticalEngine.analyzeOddsEdge(pred, 1.90, 3.50, 4.10)
        assertTrue(edge.overroundPct > 0.0)
        val fairSum = edge.fairHomeProb + edge.fairDrawProb + edge.fairAwayProb
        assertTrue(abs(fairSum - 1.0) < 0.002)
    }

    @Test
    fun crossSourceTeamNamesAndAliasesUnifyWithoutClubCollision() {
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Stade Rennais FC 1901"), StatisticalEngine.normalizeClubKey("Rennes")))
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("1. FSV Mainz 05"), StatisticalEngine.normalizeClubKey("Mainz")))
        assertFalse(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Real Madrid"), StatisticalEngine.normalizeClubKey("Atletico Madrid")))
        assertFalse(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Manchester United"), StatisticalEngine.normalizeClubKey("Manchester City")))

        val history = listOf(
            EngineMatch("fd-1", "eng.1", 1_700_000_000_000L, "completed", "eng.1:fd-66", "Manchester United FC", "eng.1:fd-62", "Everton FC", 3, 0, "FD", "verified"),
            EngineMatch("fd-2", "eng.1", 1_700_100_000_000L, "completed", "eng.1:fd-66", "Manchester United", "eng.1:fd-63", "Fulham FC", 2, 0, "FD", "verified"),
            EngineMatch("fd-3", "eng.1", 1_700_200_000_000L, "completed", "eng.1:fd-64", "Arsenal FC", "eng.1:fd-66", "Manchester United", 0, 2, "FD", "verified"),
            EngineMatch("fd-4", "eng.1", 1_700_300_000_000L, "completed", "eng.1:fd-65", "Manchester City FC", "eng.1:fd-62", "Everton FC", 0, 3, "FD", "verified"),
            EngineMatch("fd-5", "eng.1", 1_700_400_000_000L, "completed", "eng.1:fd-65", "Manchester City", "eng.1:fd-63", "Fulham FC", 0, 2, "FD", "verified"),
            EngineMatch("fd-6", "eng.1", 1_700_500_000_000L, "completed", "eng.1:fd-65", "Manchester City FC", "eng.1:fd-64", "Arsenal FC", 0, 2, "FD", "verified")
        )
        val upcomingUnited = EngineMatch(
            "espn-1", "eng.1", nowMs + 7_200_000L, "scheduled",
            "eng.1:360", "Manchester United", "eng.1:382", "Manchester City",
            null, null, "ESPN", "partial", CanonicalFixtureStatus.SCHEDULED
        )
        val pred = StatisticalEngine.predictMatch(upcomingUnited, history)
        assertEquals("moderate", pred.dataQuality)
        assertTrue(pred.homeElo > pred.awayElo)
        assertTrue(pred.homeWinProb > pred.awayWinProb)
    }

    @Test
    fun batchPredictionMatchesSinglePredictionAndScalesFast() {
        val teams = (1..20).map { "T$it" }
        val bigHistory = mutableListOf<EngineMatch>()
        var idx = 1
        for (round in 1..4) {
            for (i in teams.indices) {
                val j = (i + round) % teams.size
                if (i == j) continue
                bigHistory.add(
                    EngineMatch(
                        id = "big-$idx",
                        leagueId = "eng.1",
                        kickoffEpochMs = 1_700_000_000_000L + idx * 3_600_000L,
                        status = "completed",
                        homeTeamId = "eng.1:${teams[i]}",
                        homeTeamName = "Club ${teams[i]} FC",
                        awayTeamId = "eng.1:${teams[j]}",
                        awayTeamName = "Club ${teams[j]} FC",
                        homeScore = if (i < j) 2 else 1,
                        awayScore = if (i < j) 0 else 1,
                        sourceName = "UnitTest",
                        validationStatus = "verified",
                        authoritativeStatus = CanonicalFixtureStatus.FINISHED
                    )
                )
                idx++
            }
        }
        // Build ~760 completed matches (10 cycles)
        val fullHistory = (0 until 10).flatMap { cycle ->
            bigHistory.mapIndexed { k, m ->
                m.copy(
                    id = "c$cycle-${m.id}",
                    kickoffEpochMs = 1_690_000_000_000L + (cycle * 80L + k) * 3_600_000L
                )
            }
        }
        val targets = listOf(
            EngineMatch("t-1", "eng.1", nowMs + 3_600_000L, "scheduled", "eng.1:T1", "Club T1 FC", "eng.1:T19", "Club T19 FC", null, null, "UnitTest", "partial", CanonicalFixtureStatus.SCHEDULED),
            EngineMatch("t-2", "eng.1", nowMs + 7_200_000L, "timed", "eng.1:T2", "Club T2 FC", "eng.1:T18", "Club T18 FC", null, null, "UnitTest", "partial", CanonicalFixtureStatus.TIMED)
        )
        val batch = StatisticalEngine.predictMatchesBatch(targets, fullHistory)
        assertEquals(2, batch.size)
        for (i in targets.indices) {
            val single = StatisticalEngine.predictMatch(targets[i], fullHistory)
            assertEquals(single.homeWinProb, batch[i].homeWinProb, 1e-6)
            assertEquals(single.drawProb, batch[i].drawProb, 1e-6)
            assertEquals(single.awayWinProb, batch[i].awayWinProb, 1e-6)
        }

        val startNs = System.nanoTime()
        val suite = StatisticalEngine.evaluateHoldoutSuite(fullHistory, ModelParameters())
        val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
        assertTrue("Expected testCount > 200", suite.testCount > 200)
        assertTrue("Expected fast O(N) holdout under 3s, was ${elapsedMs}ms", elapsedMs < 3000L)
    }

    @Test
    fun newClubAliasesUnifyCleanly() {
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Genoa CFC"), StatisticalEngine.normalizeClubKey("Genoa")))
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Bologna 1909"), StatisticalEngine.normalizeClubKey("Bologna FC")))
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("SK Slavia Praha"), StatisticalEngine.normalizeClubKey("Slavia Prague")))
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("Real Racing Club de Santander"), StatisticalEngine.normalizeClubKey("Racing Santander")))
        assertTrue(StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey("PSV"), StatisticalEngine.normalizeClubKey("PSV Eindhoven")))
    }

    @Test
    fun standingsPriorAndLiveThreeNilBayesianUpdateWorkCleanly() {
        val history = sampleMatches()
        val liveMatch = EngineMatch(
            id = "live-3-0",
            leagueId = "eng.1",
            kickoffEpochMs = nowMs - 50 * 60_000L,
            status = "live",
            homeTeamId = "E",
            homeTeamName = "Team E",
            awayTeamId = "A",
            awayTeamName = "Team A",
            homeScore = 3,
            awayScore = 0,
            sourceName = "UnitTest",
            validationStatus = "partial",
            authoritativeStatus = CanonicalFixtureStatus.LIVE,
            liveMinute = 45,
            livePeriod = "HT"
        )
        val preMatch = StatisticalEngine.predictMatch(liveMatch, history)
        assertTrue("Pre-match underdog E should trail A before score conditioning", preMatch.awayWinProb > preMatch.homeWinProb)

        val liveAdjusted = StatisticalEngine.applyLiveInPlayEstimate(liveMatch, preMatch, nowMs)
        assertTrue(liveAdjusted.isLiveAdjusted)
        assertEquals(3, liveAdjusted.liveHomeScore)
        assertEquals(0, liveAdjusted.liveAwayScore)
        assertEquals(45, liveAdjusted.liveMinute)
        assertTrue("Leading 3-0 at halftime must heavily favor home side (>85%)", liveAdjusted.homeWinProb > 0.85)
        assertEquals(MostLikelyOutcome.HOME_WIN, liveAdjusted.mostLikelyOutcome)

        val live65 = StatisticalEngine.applyLiveInPlayEstimate(liveMatch.copy(liveMinute = 65, livePeriod = "2H"), preMatch, nowMs)
        assertTrue("Leading 3-0 at 65' must exceed 94%", live65.homeWinProb > 0.94)

        val standings = listOf(
            EngineStanding("eng.1:E", "eng.1", 1, "Team E", 15, 22, 38),
            EngineStanding("eng.1:A", "eng.1", 12, "Team A", 15, -6, 17)
        )
        val partialUpcoming = liveMatch.copy(status = "scheduled", homeScore = null, awayScore = null, kickoffEpochMs = nowMs + 7_200_000L, authoritativeStatus = CanonicalFixtureStatus.SCHEDULED)
        val withStandings = StatisticalEngine.predictMatch(partialUpcoming, emptyList(), standings = standings)
        assertTrue(withStandings.homeElo > withStandings.awayElo)
        assertTrue(withStandings.homeWinProb > withStandings.awayWinProb)
    }

    @Test
    fun phase1aProbabilityInvariantsHoldStrictly() {
        // 1) poissonPmf(0, λ) == exp(-λ) and sum_{k=0..12} within 1e-6 of 1.0
        for (lambda in listOf(0.65, 1.25, 1.85)) {
            assertEquals(exp(-lambda), StatisticalEngine.poissonPmf(0, lambda), 1e-12)
            val totalMass = (0..12).sumOf { k -> StatisticalEngine.poissonPmf(k, lambda) }
            assertEquals("Poisson PMF sum k=0..12 for lambda=$lambda", 1.0, totalMass, 1e-6)
        }

        // 2) dixonColesTau == 1.0 when rho == 0.0 across all cells
        for (i in 0..3) {
            for (j in 0..3) {
                assertEquals(1.0, StatisticalEngine.dixonColesTau(i, j, 1.45, 1.15, 0.0), 1e-12)
            }
        }

        // 3) Matrix sum == 1.0 within 1e-6 and all probabilities strictly inside (0, 1)
        val history = sampleMatches()
        val target = EngineMatch(
            id = "inv-1",
            leagueId = "eng.1",
            kickoffEpochMs = nowMs + 3_600_000L,
            status = "scheduled",
            homeTeamId = "B",
            homeTeamName = "Team B",
            awayTeamId = "D",
            awayTeamName = "Team D",
            homeScore = null,
            awayScore = null,
            sourceName = "UnitTest",
            validationStatus = "verified",
            authoritativeStatus = CanonicalFixtureStatus.SCHEDULED
        )
        val v14 = StatisticalEngine.predictMatch(target, history, ModelParameters(version = "v1.4-elo-coupled-dc"))
        val v10 = StatisticalEngine.predictMatch(
            target,
            history,
            ModelParameters(
                version = "v1.0-poisson-base",
                rho = 0.0,
                eloBlendWeight = 0.0,
                eloLambdaGamma = 0.0,
                opponentAdjustAlpha = 0.0,
                venueSplitWeight = 0.0
            )
        )
        for (pred in listOf(v14, v10)) {
            assertEquals(1.0, pred.homeWinProb + pred.drawProb + pred.awayWinProb, 1e-6)
            assertTrue(pred.homeWinProb in 1e-6..(1.0 - 1e-6))
            assertTrue(pred.drawProb in 1e-6..(1.0 - 1e-6))
            assertTrue(pred.awayWinProb in 1e-6..(1.0 - 1e-6))
        }

        // 4) Future completed matches strictly AFTER target kickoff never alter Elo or probabilities of an earlier match
        val futureMatch = EngineMatch(
            id = "future-leak-check",
            leagueId = "eng.1",
            kickoffEpochMs = target.kickoffEpochMs + 86_400_000L,
            status = "completed",
            homeTeamId = "D",
            homeTeamName = "Team D",
            awayTeamId = "B",
            awayTeamName = "Team B",
            homeScore = 7,
            awayScore = 0,
            sourceName = "UnitTest",
            validationStatus = "verified",
            authoritativeStatus = CanonicalFixtureStatus.FINISHED
        )
        val predBeforeFuture = StatisticalEngine.predictMatch(target, history)
        val predWithFuture = StatisticalEngine.predictMatch(target, history + futureMatch)
        assertEquals(predBeforeFuture.homeElo, predWithFuture.homeElo)
        assertEquals(predBeforeFuture.awayElo, predWithFuture.awayElo)
        assertEquals(predBeforeFuture.homeWinProb, predWithFuture.homeWinProb, 1e-12)
        assertEquals(predBeforeFuture.drawProb, predWithFuture.drawProb, 1e-12)
        assertEquals(predBeforeFuture.awayWinProb, predWithFuture.awayWinProb, 1e-12)

        // 5) Team with zero prior history never yields 0 or 1 probabilities
        val unseen = target.copy(
            id = "unseen-1",
            homeTeamId = "UNSEEN_H",
            homeTeamName = "Unseen Home FC",
            awayTeamId = "UNSEEN_A",
            awayTeamName = "Unseen Away FC"
        )
        val unseenPred = StatisticalEngine.predictMatch(unseen, emptyList())
        assertTrue(unseenPred.homeWinProb > 0.0 && unseenPred.homeWinProb < 1.0)
        assertTrue(unseenPred.drawProb > 0.0 && unseenPred.drawProb < 1.0)
        assertTrue(unseenPred.awayWinProb > 0.0 && unseenPred.awayWinProb < 1.0)
        assertEquals(1.0, unseenPred.homeWinProb + unseenPred.drawProb + unseenPred.awayWinProb, 1e-6)
    }
}
