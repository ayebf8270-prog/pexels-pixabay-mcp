package com.footballintelligence.app.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.footballintelligence.app.BuildConfig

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
        prefs.getString("champion_version", "v1.3-dixon-coles-selective")
            ?: "v1.3-dixon-coles-selective"

    fun setChampionVersion(version: String) {
        prefs.edit().putString("champion_version", version).apply()
    }

    fun getFootballDataApiKey(): String {
        val saved = prefs.getString("football_data_api_key", null)?.trim()
        if (!saved.isNullOrEmpty()) return saved
        return BuildConfig.FOOTBALL_DATA_API_KEY.trim()
    }

    fun setFootballDataApiKey(apiKey: String) {
        prefs.edit().putString("football_data_api_key", apiKey.trim()).apply()
    }

    fun getBackendServerUrl(): String {
        val saved = prefs.getString("backend_server_url", null)?.trim()
        if (!saved.isNullOrEmpty()) return saved
        return BuildConfig.FI_BACKEND_URL.trim()
    }

    fun setBackendServerUrl(url: String) {
        prefs.edit().putString("backend_server_url", url.trim()).apply()
    }
}
