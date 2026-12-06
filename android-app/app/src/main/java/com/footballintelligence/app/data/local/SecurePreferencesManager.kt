package com.footballintelligence.app.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.footballintelligence.app.BuildConfig

class SecurePreferencesManager(context: Context) {

    private val appContext = context.applicationContext

    @Volatile
    private var prefsInstance: SharedPreferences? = null

    @Synchronized
    private fun getPrefs(): SharedPreferences {
        prefsInstance?.let { return it }
        val created = createEncryptedPrefsWithRecovery(appContext)
        prefsInstance = created
        return created
    }

    private fun createEncryptedPrefsWithRecovery(context: Context): SharedPreferences {
        fun buildEncrypted(): SharedPreferences {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            return EncryptedSharedPreferences.create(
                context,
                "fi_secure_prefs",
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }

        return runCatching { buildEncrypted() }.getOrElse {
            // Recover from corrupted Android Keystore / backup restore on OEM devices
            runCatching {
                context.deleteSharedPreferences("fi_secure_prefs")
            }
            runCatching { buildEncrypted() }.getOrElse {
                context.getSharedPreferences("fi_prefs_fallback", Context.MODE_PRIVATE)
            }
        }
    }

    @Volatile private var cachedLanguage: String? = null
    @Volatile private var cachedNotifyMins: Int? = null
    @Volatile private var cachedRho: Double? = null
    @Volatile private var cachedVersion: String? = null
    @Volatile private var cachedFdKey: String? = null
    @Volatile private var cachedBackendUrl: String? = null

    fun getLanguage(): String {
        cachedLanguage?.let { return it }
        val defaultLang = if (java.util.Locale.getDefault().language == "ar") "ar" else "en"
        val v = runCatching { getPrefs().getString("language", defaultLang) }.getOrNull() ?: defaultLang
        cachedLanguage = v
        return v
    }

    fun setLanguage(lang: String) {
        cachedLanguage = lang
        runCatching { getPrefs().edit().putString("language", lang).apply() }
    }

    fun getNotifyMinutesBefore(): Int {
        cachedNotifyMins?.let { return it }
        val v = runCatching { getPrefs().getInt("notify_minutes", 30) }.getOrNull() ?: 30
        cachedNotifyMins = v
        return v
    }

    fun setNotifyMinutesBefore(minutes: Int) {
        cachedNotifyMins = minutes
        runCatching { getPrefs().edit().putInt("notify_minutes", minutes).apply() }
    }

    fun getChampionRho(): Double {
        cachedRho?.let { return it }
        val v = runCatching { getPrefs().getFloat("champion_rho", -0.11f).toDouble() }.getOrNull() ?: -0.11
        cachedRho = v
        return v
    }

    fun setChampionRho(rho: Double) {
        cachedRho = rho
        runCatching { getPrefs().edit().putFloat("champion_rho", rho.toFloat()).apply() }
    }

    fun getChampionVersion(): String {
        cachedVersion?.let { return it }
        val v = runCatching {
            getPrefs().getString("champion_version", "v1.3-dixon-coles-selective")
        }.getOrNull() ?: "v1.3-dixon-coles-selective"
        cachedVersion = v
        return v
    }

    fun setChampionVersion(version: String) {
        cachedVersion = version
        runCatching { getPrefs().edit().putString("champion_version", version).apply() }
    }

    fun getFootballDataApiKey(): String {
        cachedFdKey?.let { return it }
        val saved = runCatching { getPrefs().getString("football_data_api_key", null)?.trim() }.getOrNull()
        val resolved = if (!saved.isNullOrEmpty()) saved else BuildConfig.FOOTBALL_DATA_API_KEY.trim()
        cachedFdKey = resolved
        return resolved
    }

    fun setFootballDataApiKey(apiKey: String) {
        val clean = apiKey.trim()
        cachedFdKey = clean
        runCatching {
            if (clean.isEmpty()) {
                getPrefs().edit().remove("football_data_api_key").apply()
            } else {
                getPrefs().edit().putString("football_data_api_key", clean).apply()
            }
        }
    }

    fun clearFootballDataApiKey() {
        cachedFdKey = ""
        runCatching { getPrefs().edit().remove("football_data_api_key").apply() }
    }

    fun getBackendServerUrl(): String {
        cachedBackendUrl?.let { return it }
        val saved = runCatching { getPrefs().getString("backend_server_url", null)?.trim() }.getOrNull()
        val resolved = if (!saved.isNullOrEmpty()) saved else BuildConfig.FI_BACKEND_URL.trim()
        cachedBackendUrl = resolved
        return resolved
    }

    fun setBackendServerUrl(url: String) {
        val clean = url.trim()
        cachedBackendUrl = clean
        runCatching { getPrefs().edit().putString("backend_server_url", clean).apply() }
    }
}
