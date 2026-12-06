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
import com.footballintelligence.app.engine.CanonicalFixtureStatus
import com.footballintelligence.app.engine.EngineMatch
import com.footballintelligence.app.engine.MostLikelyOutcome
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.StatisticalEngine
import com.google.gson.GsonBuilder
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.roundToInt

class FootballRepository(
    private val dao: FootballDao,
    private val api: EspnFootballApi,
    private val footballDataApi: FootballDataApi? = null
) {
    private val trackedLeagues = listOf("eng.1", "esp.1", "ita.1", "ger.1", "fra.1", "uefa.champions")
    private val dateFormatter = DateTimeFormatter.BASIC_ISO_DATE

    fun observeMatches(): Flow<List<MatchEntity>> = dao.observeAllMatches()
    fun observeStandings(): Flow<List<StandingEntity>> = dao.observeStandings()
    fun observeSavedPredictions(): Flow<List<SavedPredictionEntity>> = dao.observeSavedPredictions()
    fun observeNotifications(): Flow<List<AppNotificationEntity>> = dao.observeNotifications()

    suspend fun syncFromSources(footballDataApiKey: String = ""): Result<Int> = runCatching {
        val nowMs = System.currentTimeMillis()
        val nowIso = Instant.ofEpochMilli(nowMs).toString()
        val existingMap = dao.getAllMatchesSnapshot().associateBy { it.id }.toMutableMap()
        val standingRows = mutableListOf<StandingEntity>()
        val canonicalTeamLookup = mutableMapOf<String, String>()

        fun registerCanonicalTeam(league: String, teamId: String, vararg names: String?) {
            if (teamId.contains(":fd-")) return
            for (n in names) {
                val norm = StatisticalEngine.normalizeClubKey(n.orEmpty())
                if (norm.isNotBlank()) {
                    canonicalTeamLookup.putIfAbsent("$league:$norm", teamId)
                }
            }
        }

        existingMap.values.forEach { m ->
            registerCanonicalTeam(m.leagueId, m.homeTeamId, m.homeTeamName)
            registerCanonicalTeam(m.leagueId, m.awayTeamId, m.awayTeamName)
        }

        val todayUtc = LocalDate.now(ZoneOffset.UTC)
        val scoreboardDates = (-2L..2L).map { todayUtc.plusDays(it).format(dateFormatter) }

        fun upsertIncomingEspn(incoming: MatchEntity) {
            registerCanonicalTeam(incoming.leagueId, incoming.homeTeamId, incoming.homeTeamName)
            registerCanonicalTeam(incoming.leagueId, incoming.awayTeamId, incoming.awayTeamName)
            val prev = existingMap[incoming.id]
            // Never overwrite a dual-verified completed score unless incoming also carries finished verification
            if (prev == null || !(prev.status == "completed" && prev.validationStatus == "dual_verified")) {
                existingMap[incoming.id] = incoming
            }
        }

        for (league in trackedLeagues) {
            runCatching {
                coroutineScope {
                    val sbList = scoreboardDates.map { dateStr ->
                        async { runCatching { api.getScoreboard(league, dateStr) }.getOrNull() }
                    }.awaitAll()
                    sbList.forEach { sb ->
                        sb?.events?.forEach { ev ->
                            parseEvent(ev, league, nowIso, nowMs)?.let(::upsertIncomingEspn)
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
                                parseEvent(ev, league, nowIso, nowMs)?.let(::upsertIncomingEspn)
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
                        mergeFootballDataMatch(existingMap, fdMatch, league, nowIso, nowMs, canonicalTeamLookup)
                    }
                }
                delay(200)
            }
        }

        // Deduplicate & revalidate all fixtures against current UTC time
        val dedupedMatches = deduplicateAndValidate(existingMap.values.toList(), nowMs, canonicalTeamLookup)
        if (dedupedMatches.isNotEmpty()) dao.upsertMatches(dedupedMatches)
        if (standingRows.isNotEmpty()) dao.upsertStandings(standingRows)

        reconcileSavedPredictions(dedupedMatches, nowMs)
        dedupedMatches.size
    }

    private fun deduplicateAndValidate(
        raw: List<MatchEntity>,
        nowMs: Long,
        canonicalTeamLookup: Map<String, String>
    ): List<MatchEntity> {
        val byKey = LinkedHashMap<String, MatchEntity>()

        fun priority(m: MatchEntity): Int {
            var s = 0
            if (!m.id.includesFd()) s += 10
            if (m.validationStatus == "dual_verified") s += 15
            if (m.authoritativeStatus == "FINISHED") s += 8
            else if (m.authoritativeStatus == "LIVE") s += 6
            else if (m.authoritativeStatus == "TIMED" || m.authoritativeStatus == "SCHEDULED") s += 4
            return s
        }

        for (candidate in raw) {
            if (candidate.kickoffEpochMs < 1_577_836_800_000L) continue
            if (candidate.homeTeamId == candidate.awayTeamId) continue
            val hNorm = StatisticalEngine.normalizeClubKey(candidate.homeTeamName)
            val aNorm = StatisticalEngine.normalizeClubKey(candidate.awayTeamName)
            if (hNorm.isBlank() || aNorm.isBlank() || hNorm == aNorm) continue

            val unifiedHomeId = canonicalTeamLookup["${candidate.leagueId}:$hNorm"] ?: candidate.homeTeamId
            val unifiedAwayId = canonicalTeamLookup["${candidate.leagueId}:$aNorm"] ?: candidate.awayTeamId

            val engineEquivalent = candidate.copy(homeTeamId = unifiedHomeId, awayTeamId = unifiedAwayId).toEngineMatch()
            val canonicalStatus = StatisticalEngine.validateFixtureStatus(engineEquivalent, nowMs)
            val cleaned = candidate.copy(
                homeTeamId = unifiedHomeId,
                awayTeamId = unifiedAwayId,
                authoritativeStatus = canonicalStatus.name,
                status = StatisticalEngine.toLegacyStatus(canonicalStatus),
                statusReason = if (canonicalStatus == CanonicalFixtureStatus.UNKNOWN) "stale_or_unverified" else null
            )

            val matchKey = byKey.entries.firstOrNull { (_, prev) ->
                prev.leagueId == cleaned.leagueId &&
                    abs(prev.kickoffEpochMs - cleaned.kickoffEpochMs) <= 36L * 3_600_000L &&
                    StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(prev.homeTeamName), hNorm) &&
                    StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(prev.awayTeamName), aNorm)
            }?.key

            if (matchKey == null) {
                byKey[cleaned.id] = cleaned
            } else {
                val prev = byKey.getValue(matchKey)
                val winner = if (priority(cleaned) >= priority(prev)) cleaned else prev
                val other = if (winner === cleaned) prev else cleaned
                byKey[matchKey] = winner.copy(
                    homeHalfScore = winner.homeHalfScore ?: other.homeHalfScore,
                    awayHalfScore = winner.awayHalfScore ?: other.awayHalfScore
                )
            }
        }
        return byKey.values.sortedBy { it.kickoffEpochMs }
    }

    private fun String.includesFd(): Boolean = contains(":fd-")

    private fun resolveCanonicalTeamId(
        leagueId: String,
        rawFdTeamId: Long?,
        shortName: String?,
        fullName: String?,
        lookup: Map<String, String>
    ): String {
        val rawNames = listOfNotNull(shortName, fullName).filter { it.isNotBlank() }
        for (raw in rawNames) {
            val norm = StatisticalEngine.normalizeClubKey(raw)
            lookup["$leagueId:$norm"]?.let { return it }
        }
        for (raw in rawNames) {
            val norm = StatisticalEngine.normalizeClubKey(raw)
            lookup.entries.firstOrNull { (k, _) ->
                k.startsWith("$leagueId:") && StatisticalEngine.clubsMatch(k.removePrefix("$leagueId:"), norm)
            }?.value?.let { return it }
        }
        val fallbackSuffix = rawFdTeamId?.toString()
            ?: StatisticalEngine.normalizeClubKey(rawNames.firstOrNull().orEmpty()).ifBlank { "unknown" }
        return "$leagueId:fd-$fallbackSuffix"
    }

    private fun mergeFootballDataMatch(
        map: MutableMap<String, MatchEntity>,
        fd: FdMatchDto,
        leagueId: String,
        nowIso: String,
        nowMs: Long,
        canonicalTeamLookup: Map<String, String>
    ) {
        val extId = fd.id?.toString() ?: return
        val hName = fd.homeTeam?.shortName ?: fd.homeTeam?.name ?: return
        val aName = fd.awayTeam?.shortName ?: fd.awayTeam?.name ?: return
        val kickoffMs = StatisticalEngine.parseValidUtcEpochMs(fd.utcDate, nowMs) ?: return

        val canonicalFd = StatisticalEngine.mapFootballDataCanonicalStatus(fd.status, hasValidKickoff = true)
        val fdStatus = StatisticalEngine.toLegacyStatus(canonicalFd)
        val ftH = fd.score?.fullTime?.home
        val ftA = fd.score?.fullTime?.away
        val htH = fd.score?.halfTime?.home
        val htA = fd.score?.halfTime?.away

        val hKey = StatisticalEngine.normalizeClubKey(hName)
        val aKey = StatisticalEngine.normalizeClubKey(aName)

        val matchedKey = map.entries.firstOrNull { (_, existing) ->
            existing.leagueId == leagueId &&
                abs(existing.kickoffEpochMs - kickoffMs) <= 36L * 3_600_000L &&
                StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(existing.homeTeamName), hKey) &&
                StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(existing.awayTeamName), aKey)
        }?.key

        if (matchedKey != null) {
            val prev = map[matchedKey] ?: return
            val upgradeStatus = canonicalFd == CanonicalFixtureStatus.FINISHED ||
                canonicalFd == CanonicalFixtureStatus.POSTPONED ||
                canonicalFd == CanonicalFixtureStatus.CANCELLED ||
                canonicalFd == CanonicalFixtureStatus.ABANDONED
            map[matchedKey] = prev.copy(
                status = if (upgradeStatus && prev.status != "completed") fdStatus else prev.status,
                authoritativeStatus = if (upgradeStatus && prev.authoritativeStatus != "FINISHED") canonicalFd.name else prev.authoritativeStatus,
                homeScore = prev.homeScore ?: if (canonicalFd == CanonicalFixtureStatus.FINISHED || canonicalFd == CanonicalFixtureStatus.LIVE) ftH else null,
                awayScore = prev.awayScore ?: if (canonicalFd == CanonicalFixtureStatus.FINISHED || canonicalFd == CanonicalFixtureStatus.LIVE) ftA else null,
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
        val preKickoffNoScore = canonicalFd == CanonicalFixtureStatus.SCHEDULED || canonicalFd == CanonicalFixtureStatus.TIMED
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
            homeScore = if (preKickoffNoScore) null else ftH,
            awayScore = if (preKickoffNoScore) null else ftA,
            homeHalfScore = if (preKickoffNoScore) null else htH,
            awayHalfScore = if (preKickoffNoScore) null else htA,
            sourceId = "football-data-v4",
            sourceName = "Football-Data.org v4",
            collectedAtIso = nowIso,
            updatedAtIso = nowIso,
            validationStatus = if (canonicalFd == CanonicalFixtureStatus.FINISHED) "verified" else "partial",
            authoritativeStatus = canonicalFd.name
        )
    }

    /**
     * Persists a pre-kickoff prediction ONLY if nowMs < kickoffEpochMs and never overwrites an existing prediction.
     */
    suspend fun savePrediction(pred: PredictionOutput, nowMs: Long = System.currentTimeMillis()): Boolean {
        if (nowMs >= pred.kickoffEpochMs) return false
        val rowId = dao.insertPredictionIfAbsent(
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
                mostLikelyOutcome = pred.mostLikelyOutcome.name,
                expectedHomeGoals = pred.expectedHomeGoals,
                expectedAwayGoals = pred.expectedAwayGoals,
                over25Prob = pred.over25Prob,
                bttsProb = pred.bttsProb,
                savedAtEpochMs = nowMs,
                evaluated = false,
                outcomeStatus = "PENDING"
            )
        )
        return rowId != -1L
    }

    /**
     * Matches finished/voided matches against stored pre-kickoff predictions without mutating original probabilities.
     */
    suspend fun reconcileSavedPredictions(matches: List<MatchEntity>, nowMs: Long = System.currentTimeMillis()): Int {
        val byId = matches.associateBy { it.id }
        val saved = dao.getSavedPredictionsSnapshot()
        var settledCount = 0

        for (item in saved) {
            if (item.evaluated) continue
            val m = byId[item.matchId] ?: continue
            val auth = StatisticalEngine.fromLegacyStatus(m.status, runCatching { CanonicalFixtureStatus.valueOf(m.authoritativeStatus) }.getOrNull())

            if (auth == CanonicalFixtureStatus.CANCELLED || auth == CanonicalFixtureStatus.ABANDONED || auth == CanonicalFixtureStatus.POSTPONED) {
                dao.settlePrediction(
                    matchId = item.matchId,
                    evaluated = true,
                    outcomeStatus = "VOID",
                    actualOutcome = auth.name,
                    actualHomeScore = m.homeScore,
                    actualAwayScore = m.awayScore,
                    isCorrect = null,
                    logLoss = null,
                    brierScore = null,
                    settledAtEpochMs = nowMs
                )
                settledCount++
                continue
            }

            if (auth == CanonicalFixtureStatus.FINISHED && m.homeScore != null && m.awayScore != null) {
                val actualEnum = when {
                    m.homeScore > m.awayScore -> MostLikelyOutcome.HOME_WIN
                    m.homeScore == m.awayScore -> MostLikelyOutcome.DRAW
                    else -> MostLikelyOutcome.AWAY_WIN
                }
                val isCorrect = item.mostLikelyOutcome == actualEnum.name
                val pActual = when (actualEnum) {
                    MostLikelyOutcome.HOME_WIN -> item.homeWinProb
                    MostLikelyOutcome.DRAW -> item.drawProb
                    MostLikelyOutcome.AWAY_WIN -> item.awayWinProb
                }.coerceIn(1e-6, 1.0 - 1e-6)
                val loss = ((-ln(pActual)) * 10_000.0).roundToInt() / 10_000.0
                val oH = if (actualEnum == MostLikelyOutcome.HOME_WIN) 1.0 else 0.0
                val oD = if (actualEnum == MostLikelyOutcome.DRAW) 1.0 else 0.0
                val oA = if (actualEnum == MostLikelyOutcome.AWAY_WIN) 1.0 else 0.0
                val brier = (((item.homeWinProb - oH).pow(2) + (item.drawProb - oD).pow(2) + (item.awayWinProb - oA).pow(2)) * 10_000.0).roundToInt() / 10_000.0

                dao.settlePrediction(
                    matchId = item.matchId,
                    evaluated = true,
                    outcomeStatus = "SETTLED",
                    actualOutcome = actualEnum.name,
                    actualHomeScore = m.homeScore,
                    actualAwayScore = m.awayScore,
                    isCorrect = isCorrect,
                    logLoss = loss,
                    brierScore = brier,
                    settledAtEpochMs = nowMs
                )
                settledCount++
            }
        }
        return settledCount
    }

    suspend fun insertNotification(item: AppNotificationEntity) {
        dao.insertNotification(item)
    }

    suspend fun exportBackupJson(): String {
        val matches = dao.getAllMatchesSnapshot()
        val tracker = dao.getSavedPredictionsSnapshot()
        val gson = GsonBuilder().setPrettyPrinting().create()
        return gson.toJson(mapOf("exportedAt" to Instant.now().toString(), "matches" to matches, "savedPredictions" to tracker))
    }

    private fun parseEvent(ev: EspnEventDto, leagueId: String, nowIso: String, nowMs: Long): MatchEntity? {
        val extId = ev.id ?: return null
        val comp = ev.competitions?.firstOrNull() ?: return null
        val competitors = comp.competitors ?: return null
        if (competitors.size < 2) return null

        val home = competitors.firstOrNull { it.homeAway == "home" } ?: competitors[0]
        val away = competitors.firstOrNull { it.homeAway == "away" } ?: competitors[1]
        val hTeamId = home.team?.id ?: return null
        val aTeamId = away.team?.id ?: return null
        if (hTeamId == aTeamId) return null

        val kickoffMs = StatisticalEngine.parseValidUtcEpochMs(ev.date, nowMs) ?: return null

        val stObj = comp.status ?: ev.status
        val canonicalStatus = StatisticalEngine.mapEspnCanonicalStatus(
            statusName = stObj?.type?.name,
            state = stObj?.type?.state,
            hasValidKickoff = true
        )
        val status = StatisticalEngine.toLegacyStatus(canonicalStatus)

        fun extractScore(raw: com.google.gson.JsonElement?): Int? {
            if (canonicalStatus != CanonicalFixtureStatus.FINISHED && canonicalStatus != CanonicalFixtureStatus.LIVE) return null
            if (raw == null || raw.isJsonNull) return null
            return runCatching {
                if (raw.isJsonObject) raw.asJsonObject.get("value")?.asInt
                else raw.asString.toDouble().toInt()
            }.getOrNull()
        }

        val hScore = extractScore(home.score)
        val aScore = extractScore(away.score)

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
            homeScore = hScore,
            awayScore = aScore,
            homeHalfScore = null,
            awayHalfScore = null,
            sourceId = "espn-public-soccer",
            sourceName = "ESPN Public Football Feed",
            collectedAtIso = nowIso,
            updatedAtIso = nowIso,
            validationStatus = if (canonicalStatus == CanonicalFixtureStatus.FINISHED && hScore != null && aScore != null) "verified" else "partial",
            authoritativeStatus = canonicalStatus.name
        )
    }
}

fun MatchEntity.toEngineMatch(): EngineMatch {
    val auth = runCatching { CanonicalFixtureStatus.valueOf(authoritativeStatus) }
        .getOrElse { StatisticalEngine.fromLegacyStatus(status) }
    return EngineMatch(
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
        validationStatus = validationStatus,
        authoritativeStatus = auth
    )
}
