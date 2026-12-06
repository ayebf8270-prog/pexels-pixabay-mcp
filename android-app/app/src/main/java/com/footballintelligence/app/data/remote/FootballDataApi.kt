package com.footballintelligence.app.data.remote

import okhttp3.OkHttpClient
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Path
import java.util.concurrent.TimeUnit

data class FdMatchesResponse(
    val matches: List<FdMatchDto>? = null
)

data class FdMatchDto(
    val id: Long? = null,
    val utcDate: String? = null,
    val status: String? = null,
    val homeTeam: FdTeamDto? = null,
    val awayTeam: FdTeamDto? = null,
    val score: FdScoreDto? = null
)

data class FdTeamDto(
    val id: Long? = null,
    val name: String? = null,
    val shortName: String? = null
)

data class FdScoreDto(
    val fullTime: FdScorePairDto? = null,
    val halfTime: FdScorePairDto? = null
)

data class FdScorePairDto(
    val home: Int? = null,
    val away: Int? = null
)

interface FootballDataApi {
    @GET("v4/competitions/{code}/matches")
    suspend fun getCompetitionMatches(
        @Path("code") competitionCode: String,
        @Header("X-Auth-Token") apiKey: String
    ): FdMatchesResponse

    companion object {
        private val CODE_MAP = mapOf(
            "eng.1" to "PL",
            "esp.1" to "PD",
            "ita.1" to "SA",
            "ger.1" to "BL1",
            "fra.1" to "FL1",
            "uefa.champions" to "CL"
        )

        fun toCompetitionCode(leagueId: String): String? = CODE_MAP[leagueId]

        fun create(): FootballDataApi {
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
                .baseUrl("https://api.football-data.org/")
                .client(client)
                .addConverterFactory(GsonConverterFactory.create())
                .build()
                .create(FootballDataApi::class.java)
        }
    }
}
