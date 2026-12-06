package com.footballintelligence.app.workers

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.footballintelligence.app.R
import com.footballintelligence.app.data.local.AppNotificationEntity
import com.footballintelligence.app.data.local.FootballDatabase
import com.footballintelligence.app.data.local.SecurePreferencesManager
import com.footballintelligence.app.data.remote.EspnFootballApi
import com.footballintelligence.app.data.remote.FootballDataApi
import com.footballintelligence.app.data.repository.FootballRepository
import com.footballintelligence.app.data.repository.toEngineMatch
import com.footballintelligence.app.engine.ModelParameters
import com.footballintelligence.app.engine.StatisticalEngine
import kotlin.math.roundToInt

class MatchSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val db = FootballDatabase.getInstance(applicationContext)
        val dao = db.footballDao()
        val prefs = SecurePreferencesManager(applicationContext)
        val repo = FootballRepository(dao, EspnFootballApi.create(), FootballDataApi.create())

        val syncRes = repo.syncFromSources(prefs.getFootballDataApiKey())
        if (syncRes.isFailure) return Result.retry()

        val nowMs = System.currentTimeMillis()
        val matches = dao.getAllMatchesSnapshot().map { it.toEngineMatch() }
        val completed = matches.filter { StatisticalEngine.isCompletedVerifiedFixture(it) }
        val upcoming = matches.filter { StatisticalEngine.isUpcomingConfirmedFixture(it, nowMs) }
        val leadMs = prefs.getNotifyMinutesBefore() * 60_000L
        val lang = prefs.getLanguage()
        val params = ModelParameters(
            version = prefs.getChampionVersion(),
            rho = prefs.getChampionRho()
        )

        val soonMatch = upcoming.firstOrNull {
            val diff = it.kickoffEpochMs - nowMs
            diff in 0..leadMs
        }

        if (soonMatch != null) {
            val pred = StatisticalEngine.predictMatch(soonMatch, completed, params)
            val title = if (lang == "ar") {
                "تبدأ المباراة قريباً: ${soonMatch.homeTeamName} ضد ${soonMatch.awayTeamName}"
            } else {
                "Match starts soon: ${soonMatch.homeTeamName} vs ${soonMatch.awayTeamName}"
            }
            val body = if (lang == "ar") {
                "التحليل الإحصائي: فوز المضيف ${(pred.homeWinProb * 100).roundToInt()}%، تعادل ${(pred.drawProb * 100).roundToInt()}%، الضيف ${(pred.awayWinProb * 100).roundToInt()}%."
            } else {
                "Statistical analysis: Home ${(pred.homeWinProb * 100).roundToInt()}%, Draw ${(pred.drawProb * 100).roundToInt()}%, Away ${(pred.awayWinProb * 100).roundToInt()}%."
            }

            dao.insertNotification(
                AppNotificationEntity(
                    id = "kickoff-${soonMatch.id}",
                    titleEn = "Match starts soon: ${soonMatch.homeTeamName} vs ${soonMatch.awayTeamName}",
                    titleAr = "تبدأ المباراة قريباً: ${soonMatch.homeTeamName} ضد ${soonMatch.awayTeamName}",
                    bodyEn = body,
                    bodyAr = body,
                    createdAtEpochMs = nowMs
                )
            )
            dispatchSystemNotification(title, body, soonMatch.id.hashCode())
        }

        return Result.success()
    }

    private fun dispatchSystemNotification(title: String, body: String, notifId: Int) {
        val manager =
            applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "football_intelligence_alerts"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                channelId,
                applicationContext.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = applicationContext.getString(R.string.notification_channel_desc)
            }
            manager.createNotificationChannel(channel)
        }
        val notif = NotificationCompat.Builder(applicationContext, channelId)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .build()
        manager.notify(notifId, notif)
    }
}
