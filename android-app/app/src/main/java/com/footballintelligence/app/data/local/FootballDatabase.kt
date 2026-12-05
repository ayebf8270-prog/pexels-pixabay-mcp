package com.footballintelligence.app.data.local

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "matches")
data class MatchEntity(
    @PrimaryKey val id: String,
    val externalId: String,
    val leagueId: String,
    val kickoffEpochMs: Long,
    val status: String,
    val homeTeamId: String,
    val homeTeamName: String,
    val awayTeamId: String,
    val awayTeamName: String,
    val homeScore: Int?,
    val awayScore: Int?,
    val homeHalfScore: Int? = null,
    val awayHalfScore: Int? = null,
    val sourceId: String,
    val sourceName: String,
    val collectedAtIso: String,
    val updatedAtIso: String,
    val validationStatus: String
)

@Entity(tableName = "standings")
data class StandingEntity(
    @PrimaryKey val teamId: String,
    val leagueId: String,
    val rank: Int,
    val teamName: String,
    val played: Int,
    val wins: Int,
    val draws: Int,
    val losses: Int,
    val goalDiff: Int,
    val points: Int
)

@Entity(tableName = "saved_predictions")
data class SavedPredictionEntity(
    @PrimaryKey val matchId: String,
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
    val savedAtEpochMs: Long,
    val evaluated: Boolean = false,
    val actualOutcome: String? = null
)

@Entity(tableName = "notifications")
data class AppNotificationEntity(
    @PrimaryKey val id: String,
    val titleEn: String,
    val titleAr: String,
    val bodyEn: String,
    val bodyAr: String,
    val createdAtEpochMs: Long
)

@Dao
interface FootballDao {
    @Query("SELECT * FROM matches ORDER BY kickoffEpochMs ASC")
    fun observeAllMatches(): Flow<List<MatchEntity>>

    @Query("SELECT * FROM matches")
    suspend fun getAllMatchesSnapshot(): List<MatchEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMatches(matches: List<MatchEntity>)

    @Query("SELECT * FROM standings ORDER BY rank ASC")
    fun observeStandings(): Flow<List<StandingEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertStandings(rows: List<StandingEntity>)

    @Query("SELECT * FROM saved_predictions ORDER BY savedAtEpochMs DESC")
    fun observeSavedPredictions(): Flow<List<SavedPredictionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertPrediction(pred: SavedPredictionEntity)

    @Query("SELECT * FROM notifications ORDER BY createdAtEpochMs DESC LIMIT 50")
    fun observeNotifications(): Flow<List<AppNotificationEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertNotification(item: AppNotificationEntity)
}

@Database(
    entities = [
        MatchEntity::class,
        StandingEntity::class,
        SavedPredictionEntity::class,
        AppNotificationEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class FootballDatabase : RoomDatabase() {
    abstract fun footballDao(): FootballDao

    companion object {
        @Volatile
        private var INSTANCE: FootballDatabase? = null

        fun getInstance(context: Context): FootballDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    FootballDatabase::class.java,
                    "football_intelligence.db"
                )
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
