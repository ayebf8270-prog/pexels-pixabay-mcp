package com.footballintelligence.app.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class SecurePreferencesManager(context: Context) {

    private val prefs: SharedPreferences = run {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "fi_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    fun getLanguage(): String = prefs.getString("language", "en") ?: "en"

    fun setLanguage(lang: String) {
        prefs.edit().putString("language", lang).apply()
    }

    fun getNotifyMinutesBefore(): Int = prefs.getInt("notify_minutes", 30)

    fun setNotifyMinutesBefore(minutes: Int) {
        prefs.edit().putInt("notify_minutes", minutes).apply()
    }

    fun getChampionRho(): Double = prefs.getFloat("champion_rho", -0.11f).toDouble()

    fun setChampionRho(rho: Double) {
        prefs.edit().putFloat("champion_rho", rho.toFloat()).apply()
    }

    fun getChampionVersion(): String =
        prefs.getString("champion_version", "v1.2-dixon-coles-calibrated")
            ?: "v1.2-dixon-coles-calibrated"

    fun setChampionVersion(version: String) {
        prefs.edit().putString("champion_version", version).apply()
    }
}
