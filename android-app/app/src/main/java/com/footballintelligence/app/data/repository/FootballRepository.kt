package com.footballintelligence.app.data.repository

import com.footballintelligence.app.data.local.AppNotificationEntity
import com.footballintelligence.app.data.local.FootballDao
import com.footballintelligence.app.data.local.MatchEntity
import com.footballintelligence.app.data.local.SavedPredictionEntity
import com.footballintelligence.app.data.local.StandingEntity
import com.footballintelligence.app.data.remote.EspnEventDto
import com.footballintelligence.app.data.remote.EspnFootballApi
import com.footballintelligence.app.data.remote.FdMatchDto
import com.footballintelligence.app.data.remote.FootballDataApi
import com.footballintelligence.app.engine.EngineMatch
import com.footballintelligence.app.engine.PredictionOutput
import com.google.gson.GsonBuilder
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import kotlin.math.abs

class FootballRepository(
    private val dao: FootballDao,
    private val api: EspnFootballApi,
    private val footballDataApi: FootballDataApi? = null
) {
    private val trackedLeagues = listOf("eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions")

    fun observeMatches(): Flow<List<MatchEntity>> = dao.observeAllMatches()
    fun observeStandings(): Flow<List<StandingEntity>> = dao.observeStandings()
    fun observeSavedPredictions(): Flow<List<SavedPredictionEntity>> = dao.observeSavedPredictions()
    fun observeNotifications(): Flow<List<AppNotificationEntity>> = dao.observeNotifications()

    suspend fun syncFromSources(footballDataApiKey: String = ""): Result<Int> = runCatching {
        val nowIso = Instant.now().toString()
        val existingMap = dao.getAllMatchesSnapshot().associateBy { it.id }.toMutableMap()
        val standingRows = mutableListOf<StandingEntity>()
        val canonicalTeamLookup = mutableMapOf<String, String>()

        fun registerCanonicalTeam(league: String, teamId: String, vararg names: String?) {
            if (teamId.contains(":fd-")) return
            for (n in names) {
                val norm = normalizeClub(n.orEmpty())
                if (norm.isNotBlank()) {
                    canonicalTeamLookup.putIfAbsent("$league:$norm", teamId)
                }
            }
        }

        existingMap.values.forEach { m ->
            registerCanonicalTeam(m.leagueId, m.homeTeamId, m.homeTeamName)
            registerCanonicalTeam(m.leagueId, m.awayTeamId, m.awayTeamName)
        }

        for (league in trackedLeagues) {
            runCatching {
                val sb = api.getScoreboard(league)
                sb.events?.forEach { ev ->
                    parseEvent(ev, league, nowIso)?.let { incoming ->
                        registerCanonicalTeam(league, incoming.homeTeamId, incoming.homeTeamName)
                        registerCanonicalTeam(league, incoming.awayTeamId, incoming.awayTeamName)
                        val prev = existingMap[incoming.id]
                        if (prev == null || !(prev.status == "completed" && prev.validationStatus == "verified")) {
                            existingMap[incoming.id] = incoming
                        }
                    }
                }

                val st = api.getStandings(league)
                val entries = st.children?.firstOrNull()?.standings?.entries.orEmpty()
                entries.forEachIndexed { idx, entry ->
                    val rawId = entry.team?.id ?: return@forEachIndexed
                    val fullTeamId = "$league:$rawId"
                    val displayName = entry.team.displayName ?: entry.team.shortDisplayName ?: rawId
                    registerCanonicalTeam(league, fullTeamId, entry.team.displayName, entry.team.shortDisplayName)
                    fun statVal(n: String): Int =
                        entry.stats?.firstOrNull { it.name == n }?.value?.toInt() ?: 0
                    standingRows.add(
                        StandingEntity(
                            teamId = fullTeamId,
                            leagueId = league,
                            rank = statVal("rank").takeIf { it > 0 } ?: (idx + 1),
                            teamName = displayName,
                            played = statVal("gamesPlayed"),
                            wins = statVal("wins"),
                            draws = statVal("ties"),
                            losses = statVal("losses"),
                            goalDiff = statVal("pointDifferential"),
                            points = statVal("points")
                        )
                    )
                }

                // Fetch full season schedules for all league clubs in bounded batches of 6
                val teamIds = entries.mapNotNull { it.team?.id }.distinct().take(24)
                coroutineScope {
                    teamIds.chunked(6).forEach { batch ->
                        val responses = batch.map { rawId ->
                            async { runCatching { api.getTeamSchedule(league, rawId) }.getOrNull() }
                        }.awaitAll()
                        responses.forEach { sched ->
                            sched?.events?.forEach { ev ->
                                parseEvent(ev, league, nowIso)?.let { incoming ->
                                    registerCanonicalTeam(league, incoming.homeTeamId, incoming.homeTeamName)
                                    registerCanonicalTeam(league, incoming.awayTeamId, incoming.awayTeamName)
                                    val prev = existingMap[incoming.id]
                                    if (prev == null || !(prev.status == "completed" && prev.validationStatus == "verified")) {
                                        existingMap[incoming.id] = incoming
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Dual-source enrichment from Football-Data.org v4 when key is provided
        val trimmedKey = footballDataApiKey.trim()
        val fdApi = footballDataApi
        if (fdApi != null && trimmedKey.isNotEmpty()) {
            for (league in trackedLeagues) {
                val code = FootballDataApi.toCompetitionCode(league) ?: continue
                runCatching {
                    val fdRes = fdApi.getCompetitionMatches(code, trimmedKey)
                    fdRes.matches?.forEach { fdMatch ->
                        mergeFootballDataMatch(existingMap, fdMatch, league, nowIso, canonicalTeamLookup)
                    }
                }
                delay(200)
            }
        }

        val allMatches = existingMap.values.toList()
        if (allMatches.isNotEmpty()) dao.upsertMatches(allMatches)
        if (standingRows.isNotEmpty()) dao.upsertStandings(standingRows)
        allMatches.size
    }

    private fun normalizeClub(name: String): String =
        name.lowercase()
            .replace(Regex("\\b(fc|cf|afc|ssc|rc|sv|ac|as|1\\.|club)\\b"), " ")
            .replace(Regex("[^a-z0-9\\s]"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

    private fun clubsReferToSameTeam(a: String, b: String): Boolean {
        val na = normalizeClub(a)
        val nb = normalizeClub(b)
        if (na.isBlank() || nb.isBlank()) return false
        if (na == nb) return true
        // Handle common Football-Data vs ESPN short names like "Tottenham" vs "Tottenham Hotspur",
        // "Wolverhampton" vs "Wolverhampton Wanderers", "Brighton" vs "Brighton & Hove Albion", "West Ham" vs "West Ham United"
        val tokensA = na.split(" ")
        val tokensB = nb.split(" ")
        return (tokensA.size >= 1 && tokensB.size > tokensA.size && nb.startsWith("$na ")) ||
            (tokensB.size >= 1 && tokensA.size > tokensB.size && na.startsWith("$nb "))
    }

    private fun resolveCanonicalTeamId(
        leagueId: String,
        rawFdTeamId: Long?,
        shortName: String?,
        fullName: String?,
        lookup: Map<String, String>
    ): String {
        val rawNames = listOfNotNull(shortName, fullName).filter { it.isNotBlank() }
        for (raw in rawNames) {
            val norm = normalizeClub(raw)
            lookup["$leagueId:$norm"]?.let { return it }
        }
        for (raw in rawNames) {
            lookup.entries.firstOrNull { (k, _) ->
                k.startsWith("$leagueId:") && clubsReferToSameTeam(k.removePrefix("$leagueId:"), raw)
            }?.value?.let { return it }
        }
        val fallbackSuffix = rawFdTeamId?.toString() ?: normalizeClub(rawNames.firstOrNull().orEmpty()).ifBlank { "unknown" }
        return "$leagueId:fd-$fallbackSuffix"
    }

    private fun mergeFootballDataMatch(
        map: MutableMap<String, MatchEntity>,
        fd: FdMatchDto,
        leagueId: String,
        nowIso: String,
        canonicalTeamLookup: Map<String, String>
    ) {
        val extId = fd.id?.toString() ?: return
        val hName = fd.homeTeam?.shortName ?: fd.homeTeam?.name ?: return
        val aName = fd.awayTeam?.shortName ?: fd.awayTeam?.name ?: return
        val kickoffMs = runCatching { Instant.parse(fd.utcDate).toEpochMilli() }.getOrNull() ?: return

        val fdStatus = when (fd.status?.uppercase()) {
            "FINISHED" -> "completed"
            "IN_PLAY", "PAUSED" -> "live"
            else -> "scheduled"
        }
        val ftH = fd.score?.fullTime?.home
        val ftA = fd.score?.fullTime?.away
        val htH = fd.score?.halfTime?.home
        val htA = fd.score?.halfTime?.away

        val matchedKey = map.entries.firstOrNull { (_, existing) ->
            existing.leagueId == leagueId &&
                abs(existing.kickoffEpochMs - kickoffMs) < 36 * 3_600_000L &&
                clubsReferToSameTeam(existing.homeTeamName, hName) &&
                clubsReferToSameTeam(existing.awayTeamName, aName)
        }?.key

        if (matchedKey != null) {
            val prev = map[matchedKey] ?: return
            map[matchedKey] = prev.copy(
                homeHalfScore = htH ?: prev.homeHalfScore,
                awayHalfScore = htA ?: prev.awayHalfScore,
                sourceName = if (prev.sourceName.contains("Football-Data")) prev.sourceName else "${prev.sourceName} + Football-Data.org",
                updatedAtIso = nowIso,
                validationStatus = if (prev.status == "completed" && fdStatus == "completed" && prev.homeScore == ftH && prev.awayScore == ftA) {
                    "dual_verified"
                } else {
                    prev.validationStatus
                }
            )
            return
        }

        val resolvedHomeId = resolveCanonicalTeamId(
            leagueId,
            fd.homeTeam?.id,
            fd.homeTeam?.shortName,
            fd.homeTeam?.name,
            canonicalTeamLookup
        )
        val resolvedAwayId = resolveCanonicalTeamId(
            leagueId,
            fd.awayTeam?.id,
            fd.awayTeam?.shortName,
            fd.awayTeam?.name,
            canonicalTeamLookup
        )

        val id = "$leagueId:fd-$extId"
        map[id] = MatchEntity(
            id = id,
            externalId = "fd-$extId",
            leagueId = leagueId,
            kickoffEpochMs = kickoffMs,
            status = fdStatus,
            homeTeamId = resolvedHomeId,
            homeTeamName = hName,
            awayTeamId = resolvedAwayId,
            awayTeamName = aName,
            homeScore = if (fdStatus == "scheduled") null else ftH,
            awayScore = if (fdStatus == "scheduled") null else ftA,
            homeHalfScore = if (fdStatus == "scheduled") null else htH,
            awayHalfScore = if (fdStatus == "scheduled") null else htA,
            sourceId = "football-data-v4",
            sourceName = "Football-Data.org v4",
            collectedAtIso = nowIso,
            updatedAtIso = nowIso,
            validationStatus = if (fdStatus == "completed") "verified" else "partial"
        )
    }

    suspend fun savePrediction(pred: PredictionOutput) {
        dao.upsertPrediction(
            SavedPredictionEntity(
                matchId = pred.matchId,
                leagueId = pred.leagueId,
                homeTeamName = pred.homeTeamName,
                awayTeamName = pred.awayTeamName,
                kickoffEpochMs = pred.kickoffEpochMs,
                modelVersion = pred.modelVersion,
                homeWinProb = pred.homeWinProb,
                drawProb = pred.drawProb,
                awayWinProb = pred.awayWinProb,
                expectedHomeGoals = pred.expectedHomeGoals,
                expectedAwayGoals = pred.expectedAwayGoals,
                savedAtEpochMs = System.currentTimeMillis()
            )
        )
    }

    suspend fun insertNotification(item: AppNotificationEntity) {
        dao.insertNotification(item)
    }

    suspend fun exportBackupJson(): String {
        val matches = dao.getAllMatchesSnapshot()
        val gson = GsonBuilder().setPrettyPrinting().create()
        return gson.toJson(mapOf("exportedAt" to Instant.now().toString(), "matches" to matches))
    }

    private fun parseEvent(ev: EspnEventDto, leagueId: String, nowIso: String): MatchEntity? {
        val extId = ev.id ?: return null
        val comp = ev.competitions?.firstOrNull() ?: return null
        val competitors = comp.competitors ?: return null
        if (competitors.size < 2) return null

        val home = competitors.firstOrNull { it.homeAway == "home" } ?: competitors[0]
        val away = competitors.firstOrNull { it.homeAway == "away" } ?: competitors[1]
        val hTeamId = home.team?.id ?: return null
        val aTeamId = away.team?.id ?: return null

        val stObj = comp.status ?: ev.status
        val state = stObj?.type?.state?.lowercase().orEmpty()
        val typeName = stObj?.type?.name?.uppercase().orEmpty()
        val status = when {
            state == "in" || typeName.contains("PROGRESS") || typeName.contains("HALF") -> "live"
            state == "post" || typeName.contains("FULL") || typeName.contains("FINAL") -> "completed"
            else -> "scheduled"
        }

        fun extractScore(raw: com.google.gson.JsonElement?): Int? {
            if (status == "scheduled" || raw == null || raw.isJsonNull) return null
            return runCatching {
                if (raw.isJsonObject) raw.asJsonObject.get("value")?.asInt
                else raw.asString.toDouble().toInt()
            }.getOrNull()
        }

        val kickoffMs = runCatching { Instant.parse(ev.date).toEpochMilli() }
            .getOrElse { System.currentTimeMillis() }

        return MatchEntity(
            id = "$leagueId:$extId",
            externalId = extId,
            leagueId = leagueId,
            kickoffEpochMs = kickoffMs,
            status = status,
            homeTeamId = "$leagueId:$hTeamId",
            homeTeamName = home.team.displayName ?: home.team.shortDisplayName ?: hTeamId,
            awayTeamId = "$leagueId:$aTeamId",
            awayTeamName = away.team.displayName ?: away.team.shortDisplayName ?: aTeamId,
            homeScore = extractScore(home.score),
            awayScore = extractScore(away.score),
            homeHalfScore = null,
            awayHalfScore = null,
            sourceId = "espn-public-soccer",
            sourceName = "ESPN Public Football Feed",
            collectedAtIso = nowIso,
            updatedAtIso = nowIso,
            validationStatus = if (status == "completed") "verified" else "partial"
        )
    }
}

fun MatchEntity.toEngineMatch(): EngineMatch = EngineMatch(
    id = id,
    leagueId = leagueId,
    kickoffEpochMs = kickoffEpochMs,
    status = status,
    homeTeamId = homeTeamId,
    homeTeamName = homeTeamName,
    awayTeamId = awayTeamId,
    awayTeamName = awayTeamName,
    homeScore = homeScore,
    awayScore = awayScore,
    sourceName = sourceName,
    validationStatus = validationStatus
)
