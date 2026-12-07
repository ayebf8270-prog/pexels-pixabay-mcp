package com.footballintelligence.app.data.remote

import com.google.gson.JsonElement
import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

data class EspnScoreboardResponse(
    val events: List<EspnEventDto>? = null
)

data class EspnScheduleResponse(
    val events: List<EspnEventDto>? = null
)

data class EspnEventDto(
    val id: String? = null,
    val date: String? = null,
    val name: String? = null,
    val competitions: List<EspnCompetitionDto>? = null,
    val status: EspnStatusDto? = null
)

data class EspnCompetitionDto(
    val competitors: List<EspnCompetitorDto>? = null,
    val status: EspnStatusDto? = null
)

data class EspnCompetitorDto(
    val homeAway: String? = null,
    val score: JsonElement? = null,
    val team: EspnTeamDto? = null
)

data class EspnTeamDto(
    val id: String? = null,
    val displayName: String? = null,
    val shortDisplayName: String? = null
)

data class EspnStatusDto(
    val displayClock: String? = null,
    val type: EspnStatusTypeDto? = null
)

data class EspnStatusTypeDto(
    val name: String? = null,
    val state: String? = null,
    val shortDetail: String? = null
)

data class EspnStandingsResponse(
    val children: List<EspnStandingChildDto>? = null
)

data class EspnStandingChildDto(
    val standings: EspnStandingGroupDto? = null
)

data class EspnStandingGroupDto(
    val entries: List<EspnStandingEntryDto>? = null
)

data class EspnStandingEntryDto(
    val team: EspnTeamDto? = null,
    val stats: List<EspnStatItemDto>? = null
)

data class EspnStatItemDto(
    val name: String? = null,
    val value: Double? = null
)

interface EspnFootballApi {
    @GET("apis/site/v2/sports/soccer/{league}/scoreboard")
    suspend fun getScoreboard(
        @Path("league") league: String,
        @Query("dates") dates: String? = null,
        @Query("_cb") cacheBuster: Long? = null
    ): EspnScoreboardResponse

    @GET("apis/v2/sports/soccer/{league}/standings")
    suspend fun getStandings(
        @Path("league") league: String
    ): EspnStandingsResponse

    @GET("apis/site/v2/sports/soccer/{league}/teams/{teamId}/schedule")
    suspend fun getTeamSchedule(
        @Path("league") league: String,
        @Path("teamId") teamId: String,
        @Query("season") season: Int? = null
    ): EspnScheduleResponse

    companion object {
        fun create(): EspnFootballApi {
            val client = OkHttpClient.Builder()
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .addInterceptor { chain ->
                    val req = chain.request().newBuilder()
                        .header("Cache-Control", "no-cache, no-store")
                        .header("Pragma", "no-cache")
                        .build()
                    chain.proceed(req)
                }
                .build()

            return Retrofit.Builder()
                .baseUrl("https://site.api.espn.com/")
                .client(client)
                .addConverterFactory(GsonConverterFactory.create())
                .build()
                .create(EspnFootballApi::class.java)
        }
    }
}
