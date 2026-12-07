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
import com.footballintelligence.app.engine.EngineStanding
import com.footballintelligence.app.engine.MostLikelyOutcome
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.engine.StatisticalEngine
import com.google.gson.GsonBuilder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import retrofit2.HttpException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.roundToInt

data class SyncSummary(
    val totalMatches: Int,
    val warningMessage: String? = null
)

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

    suspend fun syncFromSources(footballDataApiKey: String = ""): Result<SyncSummary> = withContext(Dispatchers.IO) {
        runCatching {
            val nowMs = System.currentTimeMillis()
            val nowIso = Instant.ofEpochMilli(nowMs).toString()
            val existingMap = dao.getAllMatchesSnapshot().associateBy { it.id }.toMutableMap()
            val standingRows = mutableListOf<StandingEntity>()
            val canonicalTeamLookup = HashMap<String, String>(256)
            val leagueBucketIndex = HashMap<String, MutableList<String>>(512)
            var fdWarning: String? = null

            fun bucketKey(leagueId: String, epochMs: Long): String {
                val bucket = epochMs / (36L * 3_600_000L)
                return "$leagueId:$bucket"
            }

            fun indexExistingMatch(m: MatchEntity) {
                val bk = bucketKey(m.leagueId, m.kickoffEpochMs)
                leagueBucketIndex.getOrPut(bk) { ArrayList(8) }.add(m.id)
            }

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
                indexExistingMatch(m)
            }

            val todayUtc = LocalDate.now(ZoneOffset.UTC)
            val scoreboardDates = (-2L..2L).map { todayUtc.plusDays(it).format(dateFormatter) }

            fun upsertIncomingEspn(incoming: MatchEntity, protectLiveFromStaleSchedule: Boolean = false) {
                registerCanonicalTeam(incoming.leagueId, incoming.homeTeamId, incoming.homeTeamName)
                registerCanonicalTeam(incoming.leagueId, incoming.awayTeamId, incoming.awayTeamName)
                val prev = existingMap[incoming.id]
                if (prev == null) {
                    existingMap[incoming.id] = incoming
                    indexExistingMatch(incoming)
                    return
                }
                if (prev.status == "completed" && prev.validationStatus == "dual_verified") {
                    return
                }
                if (protectLiveFromStaleSchedule) {
                    val prevAuth = prev.authoritativeStatus
                    val inAuth = incoming.authoritativeStatus
                    // Never allow delayed team-schedule endpoint to downgrade LIVE/FINISHED status or scores
                    if (prevAuth == "FINISHED" && inAuth != "FINISHED") return
                    if (prevAuth == "LIVE" && inAuth != "LIVE" && inAuth != "FINISHED") return
                    if (prevAuth == "LIVE" && inAuth == "LIVE") {
                        val prevTotal = (prev.homeScore ?: 0) + (prev.awayScore ?: 0)
                        val inTotal = (incoming.homeScore ?: 0) + (incoming.awayScore ?: 0)
                        if (prevTotal > inTotal) return
                    }
                }
                val merged = incoming.copy(
                    homeHalfScore = incoming.homeHalfScore ?: prev.homeHalfScore,
                    awayHalfScore = incoming.awayHalfScore ?: prev.awayHalfScore,
                    liveMinute = incoming.liveMinute ?: prev.liveMinute,
                    livePeriod = incoming.livePeriod ?: prev.livePeriod,
                    sourceName = if (prev.sourceName.contains("Football-Data") && !incoming.sourceName.contains("Football-Data")) {
                        "${incoming.sourceName} + Football-Data.org"
                    } else {
                        incoming.sourceName
                    }
                )
                existingMap[incoming.id] = merged
            }

            var espnNetworkSuccesses = 0

            // STAGE 0: Real-time live scoreboard (no ?dates= query + cache-buster) -> <1s live score update
            coroutineScope {
                val liveBoards = trackedLeagues.map { league ->
                    async {
                        league to runCatching {
                            api.getScoreboard(league, dates = null, cacheBuster = nowMs)
                        }.getOrNull()
                    }
                }.awaitAll()

                for ((league, sb) in liveBoards) {
                    if (sb != null) espnNetworkSuccesses++
                    sb?.events?.forEach { ev ->
                        parseEvent(ev, league, nowIso, nowMs)?.let { upsertIncomingEspn(it, protectLiveFromStaleSchedule = false) }
                    }
                }
            }

            val stage0Deduped = withContext(Dispatchers.Default) {
                deduplicateAndValidate(existingMap.values.toList(), nowMs, canonicalTeamLookup)
            }
            if (stage0Deduped.isNotEmpty()) dao.upsertMatches(stage0Deduped)

            // STAGE 1: 5-day Scoreboard Window + Standings across all 6 leagues
            val leagueTeamIds = HashMap<String, List<String>>()
            coroutineScope {
                val leagueJobs = trackedLeagues.map { league ->
                    async {
                        val sbList = scoreboardDates.map { dateStr ->
                            async { runCatching { api.getScoreboard(league, dateStr, cacheBuster = nowMs) }.getOrNull() }
                        }.awaitAll()
                        val st = async { runCatching { api.getStandings(league) }.getOrNull() }.await()
                        Triple(league, sbList, st)
                    }
                }
                val stage1Results = leagueJobs.awaitAll()

                for ((league, sbList, st) in stage1Results) {
                    sbList.forEach { sb ->
                        if (sb != null) espnNetworkSuccesses++
                        sb?.events?.forEach { ev ->
                            parseEvent(ev, league, nowIso, nowMs)?.let { upsertIncomingEspn(it, protectLiveFromStaleSchedule = false) }
                        }
                    }

                    val entries = st?.children?.firstOrNull()?.standings?.entries.orEmpty()
                    if (st != null) espnNetworkSuccesses++
                    val teamIdsForLeague = ArrayList<String>(entries.size)
                    entries.forEachIndexed { idx, entry ->
                        val rawId = entry.team?.id ?: return@forEachIndexed
                        teamIdsForLeague.add(rawId)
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
                    leagueTeamIds[league] = teamIdsForLeague.distinct().take(24)
                }
            }

            // Dual-source enrichment from Football-Data.org v4 when key is provided
            val trimmedKey = footballDataApiKey.trim()
            val fdApi = footballDataApi
            var fdSuccesses = 0
            if (fdApi != null && trimmedKey.isNotEmpty()) {
                for (league in trackedLeagues) {
                    currentCoroutineContext().ensureActive()
                    val code = FootballDataApi.toCompetitionCode(league) ?: continue
                    val fdAttempt = runCatching { fdApi.getCompetitionMatches(code, trimmedKey) }
                    if (fdAttempt.isSuccess) {
                        fdSuccesses++
                        fdAttempt.getOrNull()?.matches?.forEach { fdMatch ->
                            mergeFootballDataMatch(
                                map = existingMap,
                                bucketIndex = leagueBucketIndex,
                                fd = fdMatch,
                                leagueId = league,
                                nowIso = nowIso,
                                nowMs = nowMs,
                                canonicalTeamLookup = canonicalTeamLookup
                            )
                        }
                    } else {
                        val ex = fdAttempt.exceptionOrNull()
                        if (ex is HttpException && (ex.code() == 400 || ex.code() == 401 || ex.code() == 403)) {
                            fdWarning = "Football-Data API key rejected (HTTP ${ex.code()}). Using ESPN public feed."
                            break
                        } else if (ex is HttpException && ex.code() == 429) {
                            fdWarning = "Football-Data rate limit reached (HTTP 429). Partial sync applied."
                            break
                        }
                    }
                    delay(180)
                }
            }

            // Publish Stage 1 immediately
            val stage1Deduped = withContext(Dispatchers.Default) {
                deduplicateAndValidate(existingMap.values.toList(), nowMs, canonicalTeamLookup)
            }
            if (stage1Deduped.isNotEmpty()) dao.upsertMatches(stage1Deduped)
            if (standingRows.isNotEmpty()) dao.upsertStandings(standingRows)

            if (espnNetworkSuccesses == 0 && fdSuccesses == 0 && existingMap.isEmpty()) {
                throw IllegalStateException("Network unavailable or API requests failed. Check connection / API key.")
            }

            // STAGE 2: Full Season Team Schedules for Elo & Dixon-Coles depth (plus 2025 backfill on cold start)
            for (league in trackedLeagues) {
                currentCoroutineContext().ensureActive()
                val teamIds = leagueTeamIds[league].orEmpty()
                if (teamIds.isEmpty()) continue
                val completedInLeague = existingMap.values.count { it.leagueId == league && it.status == "completed" }
                val needs2025Backfill = completedInLeague < 220
                coroutineScope {
                    teamIds.chunked(8).forEach { batch ->
                        val responses = batch.map { rawId ->
                            async { runCatching { api.getTeamSchedule(league, rawId, season = null) }.getOrNull() }
                        }.awaitAll()
                        val backfillResponses = if (needs2025Backfill) {
                            batch.map { rawId ->
                                async { runCatching { api.getTeamSchedule(league, rawId, season = 2025) }.getOrNull() }
                            }.awaitAll()
                        } else {
                            emptyList()
                        }
                        (responses + backfillResponses).forEach { sched ->
                            sched?.events?.forEach { ev ->
                                parseEvent(ev, league, nowIso, nowMs)?.let {
                                    upsertIncomingEspn(it, protectLiveFromStaleSchedule = true)
                                }
                            }
                        }
                    }
                }
            }

            val finalDeduped = withContext(Dispatchers.Default) {
                deduplicateAndValidate(existingMap.values.toList(), nowMs, canonicalTeamLookup)
            }
            if (finalDeduped.isNotEmpty()) dao.upsertMatches(finalDeduped)

            reconcileSavedPredictions(finalDeduped, nowMs)
            SyncSummary(totalMatches = finalDeduped.size, warningMessage = fdWarning)
        }
    }

    private fun deduplicateAndValidate(
        raw: List<MatchEntity>,
        nowMs: Long,
        canonicalTeamLookup: Map<String, String>
    ): List<MatchEntity> {
        val byKey = LinkedHashMap<String, MatchEntity>(raw.size)
        val bucketMap = HashMap<String, MutableList<String>>(raw.size)

        fun priority(m: MatchEntity): Int {
            var s = 0
            if (!m.id.includesFd()) s += 6
            if (m.validationStatus == "dual_verified") s += 15
            when (m.authoritativeStatus) {
                "FINISHED" -> s += 20
                "LIVE" -> s += 12 + minOf(6, (m.homeScore ?: 0) + (m.awayScore ?: 0))
                "TIMED", "SCHEDULED" -> s += 4
            }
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

            val baseBucket = cleaned.kickoffEpochMs / (36L * 3_600_000L)
            var matchedKey: String? = null
            for (delta in -1L..1L) {
                val ids = bucketMap["${cleaned.leagueId}:${baseBucket + delta}"] ?: continue
                for (existingId in ids) {
                    val prev = byKey[existingId] ?: continue
                    if (abs(prev.kickoffEpochMs - cleaned.kickoffEpochMs) <= 36L * 3_600_000L &&
                        StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(prev.homeTeamName), hNorm) &&
                        StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(prev.awayTeamName), aNorm)
                    ) {
                        matchedKey = existingId
                        break
                    }
                }
                if (matchedKey != null) break
            }

            if (matchedKey == null) {
                byKey[cleaned.id] = cleaned
                bucketMap.getOrPut("${cleaned.leagueId}:$baseBucket") { ArrayList(4) }.add(cleaned.id)
            } else {
                val prev = byKey.getValue(matchedKey)
                val winner = if (priority(cleaned) >= priority(prev)) cleaned else prev
                val other = if (winner === cleaned) prev else cleaned

                // For LIVE matches, never lose non-zero scores from the secondary record
                val useOtherScore = (winner.authoritativeStatus == "LIVE" && other.authoritativeStatus == "LIVE") &&
                    ((other.homeScore ?: -1) + (other.awayScore ?: -1)) > ((winner.homeScore ?: -1) + (winner.awayScore ?: -1))

                byKey[matchedKey] = winner.copy(
                    homeScore = if (useOtherScore) other.homeScore else (winner.homeScore ?: other.homeScore),
                    awayScore = if (useOtherScore) other.awayScore else (winner.awayScore ?: other.awayScore),
                    homeHalfScore = winner.homeHalfScore ?: other.homeHalfScore,
                    awayHalfScore = winner.awayHalfScore ?: other.awayHalfScore,
                    liveMinute = if (useOtherScore) (other.liveMinute ?: winner.liveMinute) else (winner.liveMinute ?: other.liveMinute),
                    livePeriod = if (useOtherScore) (other.livePeriod ?: winner.livePeriod) else (winner.livePeriod ?: other.livePeriod)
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
        bucketIndex: MutableMap<String, MutableList<String>>,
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

        val baseBucket = kickoffMs / (36L * 3_600_000L)
        var matchedKey: String? = null
        for (delta in -1L..1L) {
            val candidateIds = bucketIndex["$leagueId:${baseBucket + delta}"] ?: continue
            for (cid in candidateIds) {
                val existing = map[cid] ?: continue
                if (existing.leagueId == leagueId &&
                    abs(existing.kickoffEpochMs - kickoffMs) <= 36L * 3_600_000L &&
                    StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(existing.homeTeamName), hKey) &&
                    StatisticalEngine.clubsMatch(StatisticalEngine.normalizeClubKey(existing.awayTeamName), aKey)
                ) {
                    matchedKey = cid
                    break
                }
            }
            if (matchedKey != null) break
        }

        if (matchedKey != null) {
            val prev = map[matchedKey] ?: return
            val upgradeToFinishedOrVoid = canonicalFd == CanonicalFixtureStatus.FINISHED ||
                canonicalFd == CanonicalFixtureStatus.POSTPONED ||
                canonicalFd == CanonicalFixtureStatus.CANCELLED ||
                canonicalFd == CanonicalFixtureStatus.ABANDONED
            val upgradeToLive = canonicalFd == CanonicalFixtureStatus.LIVE &&
                prev.authoritativeStatus != "FINISHED" &&
                prev.authoritativeStatus != "LIVE"
            val shouldUpgradeStatus = (upgradeToFinishedOrVoid && prev.status != "completed") || upgradeToLive

            val (resolvedHomeScore, resolvedAwayScore) = when {
                canonicalFd == CanonicalFixtureStatus.FINISHED && ftH != null && ftA != null -> ftH to ftA
                canonicalFd == CanonicalFixtureStatus.LIVE && ftH != null && ftA != null -> {
                    val prevSum = (prev.homeScore ?: -1) + (prev.awayScore ?: -1)
                    val fdSum = ftH + ftA
                    if (prev.homeScore == null || prev.awayScore == null || fdSum > prevSum) {
                        ftH to ftA
                    } else {
                        prev.homeScore to prev.awayScore
                    }
                }
                else -> prev.homeScore to prev.awayScore
            }

            map[matchedKey] = prev.copy(
                status = if (shouldUpgradeStatus) fdStatus else prev.status,
                authoritativeStatus = if (shouldUpgradeStatus) canonicalFd.name else prev.authoritativeStatus,
                homeScore = resolvedHomeScore,
                awayScore = resolvedAwayScore,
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
        val created = MatchEntity(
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
        map[id] = created
        bucketIndex.getOrPut("$leagueId:$baseBucket") { ArrayList(8) }.add(id)
    }

    /**
     * Persists a pre-kickoff prediction ONLY if nowMs < kickoffEpochMs and never overwrites an existing prediction.
     */
    suspend fun savePrediction(pred: PredictionOutput, nowMs: Long = System.currentTimeMillis()): Boolean =
        withContext(Dispatchers.IO) {
            if (nowMs >= pred.kickoffEpochMs) return@withContext false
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
            rowId != -1L
        }

    /**
     * Matches finished/voided matches against stored pre-kickoff predictions without mutating original probabilities.
     */
    suspend fun reconcileSavedPredictions(matches: List<MatchEntity>, nowMs: Long = System.currentTimeMillis()): Int =
        withContext(Dispatchers.IO) {
            val byId = matches.associateBy { it.id }
            val saved = dao.getSavedPredictionsSnapshot()
            var settledCount = 0

            for (item in saved) {
                if (item.evaluated) continue
                val m = byId[item.matchId] ?: continue
                val auth = StatisticalEngine.fromLegacyStatus(
                    m.status,
                    runCatching { CanonicalFixtureStatus.valueOf(m.authoritativeStatus) }.getOrNull()
                )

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
            settledCount
        }

    suspend fun insertNotification(item: AppNotificationEntity) = withContext(Dispatchers.IO) {
        dao.insertNotification(item)
    }

    suspend fun exportBackupJson(): String = withContext(Dispatchers.IO) {
        val matches = dao.getAllMatchesSnapshot()
        val tracker = dao.getSavedPredictionsSnapshot()
        withContext(Dispatchers.Default) {
            val gson = GsonBuilder().setPrettyPrinting().create()
            gson.toJson(mapOf("exportedAt" to Instant.now().toString(), "matches" to matches, "savedPredictions" to tracker))
        }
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
                if (raw.isJsonObject) {
                    val obj = raw.asJsonObject
                    obj.get("value")?.asInt ?: obj.get("displayValue")?.asString?.toDoubleOrNull()?.toInt()
                } else {
                    raw.asString.toDouble().toInt()
                }
            }.getOrNull()
        }

        val hScore = extractScore(home.score)
        val aScore = extractScore(away.score)

        val (liveMinute, livePeriod) = if (canonicalStatus == CanonicalFixtureStatus.LIVE) {
            parseLiveClock(
                displayClock = stObj?.displayClock,
                shortDetail = stObj?.type?.shortDetail,
                statusName = stObj?.type?.name
            )
        } else {
            null to null
        }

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
            authoritativeStatus = canonicalStatus.name,
            liveMinute = liveMinute,
            livePeriod = livePeriod
        )
    }

    private fun parseLiveClock(
        displayClock: String?,
        shortDetail: String?,
        statusName: String?
    ): Pair<Int?, String?> {
        val statusUpper = (statusName ?: "").uppercase()
        val raw = (displayClock ?: shortDetail ?: "").trim()
        if (statusUpper.contains("HALFTIME") || raw.equals("HT", ignoreCase = true)) {
            return 45 to "HT"
        }
        val match = Regex("(\\d+)(?:\\s*'?\\s*\\+\\s*(\\d+))?").find(raw)
        val minute = if (match != null) {
            val base = match.groupValues[1].toIntOrNull()
            val added = match.groupValues.getOrNull(2)?.toIntOrNull() ?: 0
            base?.let { (it + added).coerceIn(1, 125) }
        } else {
            null
        }
        val period = when {
            statusUpper.contains("SECOND") -> "2H"
            statusUpper.contains("FIRST") -> "1H"
            minute != null && minute > 45 -> "2H"
            minute != null -> "1H"
            else -> null
        }
        return minute to period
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
        authoritativeStatus = auth,
        liveMinute = liveMinute,
        livePeriod = livePeriod
    )
}

fun StandingEntity.toEngineStanding(): EngineStanding = EngineStanding(
    teamId = teamId,
    leagueId = leagueId,
    rank = rank,
    teamName = teamName,
    played = played,
    goalDiff = goalDiff,
    points = points
)
