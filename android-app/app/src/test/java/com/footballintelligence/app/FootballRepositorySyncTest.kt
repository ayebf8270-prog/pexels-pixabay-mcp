package com.footballintelligence.app

import com.footballintelligence.app.data.local.AppNotificationEntity
import com.footballintelligence.app.data.local.FootballDao
import com.footballintelligence.app.data.local.MatchEntity
import com.footballintelligence.app.data.local.SavedPredictionEntity
import com.footballintelligence.app.data.local.StandingEntity
import com.footballintelligence.app.data.remote.EspnCompetitionDto
import com.footballintelligence.app.data.remote.EspnCompetitorDto
import com.footballintelligence.app.data.remote.EspnEventDto
import com.footballintelligence.app.data.remote.EspnFootballApi
import com.footballintelligence.app.data.remote.EspnScheduleResponse
import com.footballintelligence.app.data.remote.EspnScoreboardResponse
import com.footballintelligence.app.data.remote.EspnStandingsResponse
import com.footballintelligence.app.data.remote.EspnStatusDto
import com.footballintelligence.app.data.remote.EspnStatusTypeDto
import com.footballintelligence.app.data.remote.EspnTeamDto
import com.footballintelligence.app.data.remote.FdMatchDto
import com.footballintelligence.app.data.remote.FdMatchesResponse
import com.footballintelligence.app.data.remote.FdScoreDto
import com.footballintelligence.app.data.remote.FdScorePairDto
import com.footballintelligence.app.data.remote.FdTeamDto
import com.footballintelligence.app.data.remote.FootballDataApi
import com.footballintelligence.app.data.repository.FootballRepository
import com.google.gson.JsonPrimitive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class FootballRepositorySyncTest {

    private class FakeFootballDao(initialMatches: List<MatchEntity> = emptyList()) : FootballDao {
        private val matchesFlow = MutableStateFlow(initialMatches)
        private val standingsFlow = MutableStateFlow<List<StandingEntity>>(emptyList())
        private val savedFlow = MutableStateFlow<List<SavedPredictionEntity>>(emptyList())
        private val notifFlow = MutableStateFlow<List<AppNotificationEntity>>(emptyList())

        override fun observeAllMatches(): Flow<List<MatchEntity>> = matchesFlow
        override suspend fun getAllMatchesSnapshot(): List<MatchEntity> = matchesFlow.value
        override suspend fun getCompletedMatchCount(): Int = matchesFlow.value.count { it.status == "completed" }
        override suspend fun upsertMatches(matches: List<MatchEntity>) {
            val map = matchesFlow.value.associateBy { it.id }.toMutableMap()
            matches.forEach { map[it.id] = it }
            matchesFlow.value = map.values.toList()
        }

        override fun observeStandings(): Flow<List<StandingEntity>> = standingsFlow
        override suspend fun upsertStandings(rows: List<StandingEntity>) {
            standingsFlow.value = rows
        }

        override fun observeSavedPredictions(): Flow<List<SavedPredictionEntity>> = savedFlow
        override suspend fun getSavedPredictionsSnapshot(): List<SavedPredictionEntity> = savedFlow.value
        override suspend fun insertPredictionIfAbsent(pred: SavedPredictionEntity): Long {
            if (savedFlow.value.any { it.matchId == pred.matchId }) return -1L
            savedFlow.value = savedFlow.value + pred
            return 1L
        }

        override suspend fun settlePrediction(
            matchId: String,
            evaluated: Boolean,
            outcomeStatus: String,
            actualOutcome: String?,
            actualHomeScore: Int?,
            actualAwayScore: Int?,
            isCorrect: Boolean?,
            logLoss: Double?,
            brierScore: Double?,
            settledAtEpochMs: Long
        ) {
            savedFlow.value = savedFlow.value.map {
                if (it.matchId == matchId) {
                    it.copy(
                        evaluated = evaluated,
                        outcomeStatus = outcomeStatus,
                        actualOutcome = actualOutcome,
                        actualHomeScore = actualHomeScore,
                        actualAwayScore = actualAwayScore,
                        isCorrect = isCorrect,
                        logLoss = logLoss,
                        brierScore = brierScore,
                        settledAtEpochMs = settledAtEpochMs
                    )
                } else it
            }
        }

        override fun observeNotifications(): Flow<List<AppNotificationEntity>> = notifFlow
        override suspend fun insertNotification(item: AppNotificationEntity) {
            notifFlow.value = notifFlow.value + item
        }
    }

    @Test
    fun liveZeroZeroScoresUpdateCleanlyAcrossEspnAndFootballData() = runTest {
        val kickoffMs = System.currentTimeMillis() - 45 * 60_000L
        val kickoffIso = Instant.ofEpochMilli(kickoffMs).toString()

        // Existing DB rows stuck at 0-0 before goals were scored
        val initialAthletic = MatchEntity(
            id = "esp.1:401882785",
            externalId = "401882785",
            leagueId = "esp.1",
            kickoffEpochMs = kickoffMs,
            status = "live",
            homeTeamId = "esp.1:93",
            homeTeamName = "Athletic",
            awayTeamId = "esp.1:86",
            awayTeamName = "Real Madrid",
            homeScore = 0,
            awayScore = 0,
            homeHalfScore = 0,
            awayHalfScore = 0,
            sourceId = "espn-public-soccer",
            sourceName = "ESPN Public Football Feed + Football-Data.org",
            collectedAtIso = kickoffIso,
            updatedAtIso = kickoffIso,
            validationStatus = "partial",
            authoritativeStatus = "LIVE"
        )
        val initialRennes = MatchEntity(
            id = "fra.1:401876380",
            externalId = "401876380",
            leagueId = "fra.1",
            kickoffEpochMs = kickoffMs,
            status = "live",
            homeTeamId = "fra.1:169",
            homeTeamName = "Rennes",
            awayTeamId = "fra.1:6997",
            awayTeamName = "Brest",
            homeScore = 0,
            awayScore = 0,
            sourceId = "espn-public-soccer",
            sourceName = "ESPN Public Football Feed",
            collectedAtIso = kickoffIso,
            updatedAtIso = kickoffIso,
            validationStatus = "partial",
            authoritativeStatus = "LIVE"
        )

        val dao = FakeFootballDao(listOf(initialAthletic, initialRennes))

        // Scenario:
        // - Athletic vs Real Madrid: ESPN live board already has 1-1, while FD lags at 0-0
        // - Rennes vs Brest: ESPN still has 0-0, while FD already updated to 2-1
        val fakeEspn = object : EspnFootballApi {
            override suspend fun getScoreboard(league: String, dates: String?, cacheBuster: Long?): EspnScoreboardResponse {
                return when (league) {
                    "esp.1" -> EspnScoreboardResponse(
                        events = listOf(
                            EspnEventDto(
                                id = "401882785",
                                date = kickoffIso,
                                competitions = listOf(
                                    EspnCompetitionDto(
                                        competitors = listOf(
                                            EspnCompetitorDto("home", JsonPrimitive("1"), EspnTeamDto("93", "Athletic Club", "Athletic")),
                                            EspnCompetitorDto("away", JsonPrimitive("1"), EspnTeamDto("86", "Real Madrid", "Real Madrid"))
                                        ),
                                        status = EspnStatusDto(
                                            displayClock = "67'",
                                            type = EspnStatusTypeDto("STATUS_SECOND_HALF", "in", "67'")
                                        )
                                    )
                                )
                            )
                        )
                    )
                    "fra.1" -> EspnScoreboardResponse(
                        events = listOf(
                            EspnEventDto(
                                id = "401876380",
                                date = kickoffIso,
                                competitions = listOf(
                                    EspnCompetitionDto(
                                        competitors = listOf(
                                            EspnCompetitorDto("home", JsonPrimitive("0"), EspnTeamDto("169", "Stade Rennais", "Rennes")),
                                            EspnCompetitorDto("away", JsonPrimitive("0"), EspnTeamDto("6997", "Stade Brestois 29", "Brest"))
                                        ),
                                        status = EspnStatusDto(
                                            displayClock = "HT",
                                            type = EspnStatusTypeDto("STATUS_HALFTIME", "in", "HT")
                                        )
                                    )
                                )
                            )
                        )
                    )
                    else -> EspnScoreboardResponse(events = emptyList())
                }
            }

            override suspend fun getStandings(league: String): EspnStandingsResponse = EspnStandingsResponse(emptyList())
            override suspend fun getTeamSchedule(league: String, teamId: String, season: Int?): EspnScheduleResponse =
                EspnScheduleResponse(emptyList())
        }

        val fakeFd = object : FootballDataApi {
            override suspend fun getCompetitionMatches(competitionCode: String, apiKey: String): FdMatchesResponse {
                return when (competitionCode) {
                    "PD" -> FdMatchesResponse(
                        matches = listOf(
                            FdMatchDto(
                                id = 9001L,
                                utcDate = kickoffIso,
                                status = "IN_PLAY",
                                homeTeam = FdTeamDto(77L, "Athletic Club", "Athletic"),
                                awayTeam = FdTeamDto(86L, "Real Madrid CF", "Real Madrid"),
                                score = FdScoreDto(
                                    fullTime = FdScorePairDto(0, 0),
                                    halfTime = FdScorePairDto(0, 0)
                                )
                            )
                        )
                    )
                    "FL1" -> FdMatchesResponse(
                        matches = listOf(
                            FdMatchDto(
                                id = 9002L,
                                utcDate = kickoffIso,
                                status = "PAUSED",
                                homeTeam = FdTeamDto(529L, "Stade Rennais FC 1901", "Rennes"),
                                awayTeam = FdTeamDto(512L, "Stade Brestois 29", "Brest"),
                                score = FdScoreDto(
                                    fullTime = FdScorePairDto(2, 1),
                                    halfTime = FdScorePairDto(2, 1)
                                )
                            )
                        )
                    )
                    else -> FdMatchesResponse(emptyList())
                }
            }
        }

        val repo = FootballRepository(dao, fakeEspn, fakeFd)
        val res = repo.syncFromSources("dummy-key")
        assertTrue(res.isSuccess)

        val updated = dao.getAllMatchesSnapshot().associateBy { it.id }
        val athletic = updated.getValue("esp.1:401882785")
        val rennes = updated.getValue("fra.1:401876380")

        assertEquals(1, athletic.homeScore)
        assertEquals(1, athletic.awayScore)
        assertEquals(0, athletic.homeHalfScore)
        assertEquals(0, athletic.awayHalfScore)
        assertEquals(67, athletic.liveMinute)
        assertEquals("2H", athletic.livePeriod)

        assertEquals(2, rennes.homeScore)
        assertEquals(1, rennes.awayScore)
        assertEquals(2, rennes.homeHalfScore)
        assertEquals(1, rennes.awayHalfScore)
        assertEquals(45, rennes.liveMinute)
        assertEquals("HT", rennes.livePeriod)
    }
}
