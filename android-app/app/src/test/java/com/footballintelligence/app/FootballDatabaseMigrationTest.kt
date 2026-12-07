package com.footballintelligence.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import androidx.room.testing.MigrationTestHelper
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import com.footballintelligence.app.data.local.FootballDatabase
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FootballDatabaseMigrationTest {

    @get:Rule
    val helper = MigrationTestHelper(
        InstrumentationRegistry.getInstrumentation(),
        FootballDatabase::class.java
    )

    @Test
    fun migrationTestHelperValidatesV4WithRowsInMatchesStandingsSavedPredictions() = runTest {
        val dbName = "migration-v4-seeded.db"
        helper.createDatabase(dbName, 4).use { db ->
            db.execSQL(
                """
                INSERT INTO matches (
                    id, externalId, leagueId, kickoffEpochMs, status,
                    homeTeamId, homeTeamName, awayTeamId, awayTeamName,
                    homeScore, awayScore, homeHalfScore, awayHalfScore,
                    sourceId, sourceName, collectedAtIso, updatedAtIso,
                    validationStatus, authoritativeStatus, statusReason, liveMinute, livePeriod
                ) VALUES (
                    'eng.1:1001', '1001', 'eng.1', 1765000000000, 'completed',
                    'eng.1:1', 'Arsenal', 'eng.1:2', 'Chelsea',
                    2, 1, 1, 0,
                    'espn', 'ESPN', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z',
                    'verified', 'FINISHED', NULL, NULL, NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                INSERT INTO standings (
                    teamId, leagueId, rank, teamName, played, wins, draws, losses, goalDiff, points
                ) VALUES (
                    'eng.1:1', 'eng.1', 1, 'Arsenal', 15, 11, 3, 1, 22, 36
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                INSERT INTO saved_predictions (
                    matchId, leagueId, homeTeamName, awayTeamName, kickoffEpochMs,
                    modelVersion, homeWinProb, drawProb, awayWinProb, mostLikelyOutcome,
                    expectedHomeGoals, expectedAwayGoals, over25Prob, bttsProb,
                    savedAtEpochMs, evaluated, outcomeStatus, actualOutcome,
                    actualHomeScore, actualAwayScore, isCorrect, logLoss, brierScore, settledAtEpochMs
                ) VALUES (
                    'eng.1:2002', 'eng.1', 'Arsenal', 'Liverpool', 1766000000000,
                    'v1.4-elo-coupled-dc', 0.45, 0.27, 0.28, 'HOME_WIN',
                    1.62, 1.18, 0.54, 0.56,
                    1765900000000, 0, 'PENDING', NULL,
                    NULL, NULL, NULL, NULL, NULL, NULL
                )
                """.trimIndent()
            )
        }

        helper.runMigrationsAndValidate(dbName, 4, true, FootballDatabase.MIGRATION_3_4).use { validated ->
            validated.query("SELECT COUNT(*) FROM matches").use { c ->
                assertTrue(c.moveToFirst())
                assertEquals(1, c.getInt(0))
            }
            validated.query("SELECT COUNT(*) FROM standings").use { c ->
                assertTrue(c.moveToFirst())
                assertEquals(1, c.getInt(0))
            }
            validated.query("SELECT COUNT(*) FROM saved_predictions").use { c ->
                assertTrue(c.moveToFirst())
                assertEquals(1, c.getInt(0))
            }
        }
    }

    @Test
    fun migration3To4PreservesAllExistingRowsWithoutDestructiveReset() = runTest {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val dbFile = context.getDatabasePath("migration-v3-upgrade.db")
        dbFile.parentFile?.mkdirs()
        if (dbFile.exists()) dbFile.delete()

        SQLiteDatabase.openOrCreateDatabase(dbFile, null).use { sqlite ->
            sqlite.execSQL(
                """
                CREATE TABLE IF NOT EXISTS matches (
                    id TEXT NOT NULL PRIMARY KEY,
                    externalId TEXT NOT NULL,
                    leagueId TEXT NOT NULL,
                    kickoffEpochMs INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    homeTeamId TEXT NOT NULL,
                    homeTeamName TEXT NOT NULL,
                    awayTeamId TEXT NOT NULL,
                    awayTeamName TEXT NOT NULL,
                    homeScore INTEGER,
                    awayScore INTEGER,
                    homeHalfScore INTEGER,
                    awayHalfScore INTEGER,
                    sourceId TEXT NOT NULL,
                    sourceName TEXT NOT NULL,
                    collectedAtIso TEXT NOT NULL,
                    updatedAtIso TEXT NOT NULL,
                    validationStatus TEXT NOT NULL,
                    authoritativeStatus TEXT NOT NULL,
                    statusReason TEXT
                )
                """.trimIndent()
            )
            sqlite.execSQL(
                """
                CREATE TABLE IF NOT EXISTS standings (
                    teamId TEXT NOT NULL PRIMARY KEY,
                    leagueId TEXT NOT NULL,
                    rank INTEGER NOT NULL,
                    teamName TEXT NOT NULL,
                    played INTEGER NOT NULL,
                    wins INTEGER NOT NULL,
                    draws INTEGER NOT NULL,
                    losses INTEGER NOT NULL,
                    goalDiff INTEGER NOT NULL,
                    points INTEGER NOT NULL
                )
                """.trimIndent()
            )
            sqlite.execSQL(
                """
                CREATE TABLE IF NOT EXISTS saved_predictions (
                    matchId TEXT NOT NULL PRIMARY KEY,
                    leagueId TEXT NOT NULL,
                    homeTeamName TEXT NOT NULL,
                    awayTeamName TEXT NOT NULL,
                    kickoffEpochMs INTEGER NOT NULL,
                    modelVersion TEXT NOT NULL,
                    homeWinProb REAL NOT NULL,
                    drawProb REAL NOT NULL,
                    awayWinProb REAL NOT NULL,
                    mostLikelyOutcome TEXT NOT NULL,
                    expectedHomeGoals REAL NOT NULL,
                    expectedAwayGoals REAL NOT NULL,
                    over25Prob REAL NOT NULL,
                    bttsProb REAL NOT NULL,
                    savedAtEpochMs INTEGER NOT NULL,
                    evaluated INTEGER NOT NULL,
                    outcomeStatus TEXT NOT NULL,
                    actualOutcome TEXT,
                    actualHomeScore INTEGER,
                    actualAwayScore INTEGER,
                    isCorrect INTEGER,
                    logLoss REAL,
                    brierScore REAL,
                    settledAtEpochMs INTEGER
                )
                """.trimIndent()
            )
            sqlite.execSQL(
                """
                CREATE TABLE IF NOT EXISTS notifications (
                    id TEXT NOT NULL PRIMARY KEY,
                    titleEn TEXT NOT NULL,
                    titleAr TEXT NOT NULL,
                    bodyEn TEXT NOT NULL,
                    bodyAr TEXT NOT NULL,
                    createdAtEpochMs INTEGER NOT NULL
                )
                """.trimIndent()
            )
            sqlite.execSQL(
                """
                INSERT INTO matches VALUES (
                    'esp.1:500', '500', 'esp.1', 1765000000000, 'completed',
                    'esp.1:83', 'Barcelona', 'esp.1:86', 'Real Madrid',
                    2, 1, 1, 1,
                    'espn', 'ESPN', '2026-12-01T00:00:00Z', '2026-12-01T02:00:00Z',
                    'verified', 'FINISHED', NULL
                )
                """.trimIndent()
            )
            sqlite.execSQL(
                "INSERT INTO standings VALUES ('esp.1:83', 'esp.1', 1, 'Barcelona', 14, 11, 2, 1, 20, 35)"
            )
            sqlite.execSQL(
                """
                INSERT INTO saved_predictions VALUES (
                    'esp.1:501', 'esp.1', 'Barcelona', 'Atletico Madrid', 1766500000000,
                    'v1.3-dc-elo', 0.52, 0.25, 0.23, 'HOME_WIN',
                    1.75, 1.05, 0.58, 0.55,
                    1766000000000, 0, 'PENDING', NULL, NULL, NULL, NULL, NULL, NULL, NULL
                )
                """.trimIndent()
            )
            sqlite.version = 3
        }

        val migrated = Room.databaseBuilder(context, FootballDatabase::class.java, dbFile.absolutePath)
            .addMigrations(FootballDatabase.MIGRATION_3_4)
            .allowMainThreadQueries()
            .build()
        try {
            val matches = migrated.footballDao().getAllMatchesSnapshot()
            val standings = migrated.footballDao().observeStandings().first()
            val saved = migrated.footballDao().getSavedPredictionsSnapshot()
            assertEquals(1, matches.size)
            assertEquals("Barcelona", matches[0].homeTeamName)
            assertNull(matches[0].liveMinute)
            assertNull(matches[0].livePeriod)
            assertEquals(1, standings.size)
            assertEquals(1, saved.size)
            assertEquals("PENDING", saved[0].outcomeStatus)
        } finally {
            migrated.close()
            dbFile.delete()
        }
    }

    @Test
    fun missingMigrationFailsExplicitlyAndPreservesDatabaseFile() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val dbFile = context.getDatabasePath("migration-fail-preserve.db")
        dbFile.parentFile?.mkdirs()
        if (dbFile.exists()) dbFile.delete()

        SQLiteDatabase.openOrCreateDatabase(dbFile, null).use { sqlite ->
            sqlite.execSQL("CREATE TABLE sentinel (id INTEGER PRIMARY KEY, note TEXT)")
            sqlite.execSQL("INSERT INTO sentinel VALUES (1, 'must-not-be-deleted')")
            sqlite.version = 2 // No migration from v2 -> v4
        }
        val sizeBefore = dbFile.length()
        assertTrue(sizeBefore > 0L)

        val brokenDb = Room.databaseBuilder(context, FootballDatabase::class.java, dbFile.absolutePath)
            .addMigrations(FootballDatabase.MIGRATION_3_4)
            .allowMainThreadQueries()
            .build()
        try {
            brokenDb.openHelper.writableDatabase
            fail("Expected IllegalStateException when migration 2->4 is absent")
        } catch (expected: IllegalStateException) {
            assertTrue(dbFile.exists())
            assertTrue(dbFile.length() >= sizeBefore)
        } finally {
            brokenDb.close()
            dbFile.delete()
        }
    }
}
