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
    val validationStatus: String,
    val authoritativeStatus: String = "UNKNOWN",
    val statusReason: String? = null,
    val liveMinute: Int? = null,
    val livePeriod: String? = null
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
    val mostLikelyOutcome: String = "HOME_WIN",
    val expectedHomeGoals: Double,
    val expectedAwayGoals: Double,
    val over25Prob: Double = 0.0,
    val bttsProb: Double = 0.0,
    val savedAtEpochMs: Long,
    val evaluated: Boolean = false,
    val outcomeStatus: String = "PENDING", // "PENDING", "SETTLED", "VOID"
    val actualOutcome: String? = null,
    val actualHomeScore: Int? = null,
    val actualAwayScore: Int? = null,
    val isCorrect: Boolean? = null,
    val logLoss: Double? = null,
    val brierScore: Double? = null,
    val settledAtEpochMs: Long? = null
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

    @Query("SELECT COUNT(*) FROM matches WHERE status = 'completed'")
    suspend fun getCompletedMatchCount(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMatches(matches: List<MatchEntity>)

    @Query("SELECT * FROM standings ORDER BY rank ASC")
    fun observeStandings(): Flow<List<StandingEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertStandings(rows: List<StandingEntity>)

    @Query("SELECT * FROM saved_predictions ORDER BY kickoffEpochMs DESC")
    fun observeSavedPredictions(): Flow<List<SavedPredictionEntity>>

    @Query("SELECT * FROM saved_predictions")
    suspend fun getSavedPredictionsSnapshot(): List<SavedPredictionEntity>

    /** Enforces immutable pre-kickoff prediction persistence: ignores conflicts on existing matchId. */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertPredictionIfAbsent(pred: SavedPredictionEntity): Long

    @Query(
        "UPDATE saved_predictions SET evaluated = :evaluated, outcomeStatus = :outcomeStatus, actualOutcome = :actualOutcome, " +
            "actualHomeScore = :actualHomeScore, actualAwayScore = :actualAwayScore, isCorrect = :isCorrect, " +
            "logLoss = :logLoss, brierScore = :brierScore, settledAtEpochMs = :settledAtEpochMs WHERE matchId = :matchId"
    )
    suspend fun settlePrediction(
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
    )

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
    version = 4,
    exportSchema = false
)
abstract class FootballDatabase : RoomDatabase() {
    abstract fun footballDao(): FootballDao

    companion object {
        @Volatile
        private var INSTANCE: FootballDatabase? = null

        private val MIGRATION_3_4 = object : androidx.room.migration.Migration(3, 4) {
            override fun migrate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE matches ADD COLUMN liveMinute INTEGER")
                db.execSQL("ALTER TABLE matches ADD COLUMN livePeriod TEXT")
            }
        }

        fun getInstance(context: Context): FootballDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    FootballDatabase::class.java,
                    "football_intelligence.db"
                )
                    .addMigrations(MIGRATION_3_4)
                    .fallbackToDestructiveMigration()
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
