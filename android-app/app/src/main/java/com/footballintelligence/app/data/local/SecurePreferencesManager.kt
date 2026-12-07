package com.footballintelligence.app.data.local

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.footballintelligence.app.BuildConfig
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface AesGcmSecretCipher {
    fun encrypt(plaintext: String): Pair<String, String>
    fun decrypt(ciphertextB64: String, ivB64: String): String
}

class AndroidKeyStoreAesGcmCipher(
    private val keyAlias: String = DEFAULT_KEY_ALIAS
) : AesGcmSecretCipher {

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(keyAlias, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            keyAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setRandomizedEncryptionRequired(true)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    override fun encrypt(plaintext: String): Pair<String, String> {
        val key = getOrCreateKey()
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key)
        val ciphertext = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
        val iv = cipher.iv
        return Base64.encodeToString(ciphertext, Base64.NO_WRAP) to
            Base64.encodeToString(iv, Base64.NO_WRAP)
    }

    override fun decrypt(ciphertextB64: String, ivB64: String): String {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val key = (keyStore.getKey(keyAlias, null) as? SecretKey)
            ?: throw IllegalStateException("Android Keystore key missing for $keyAlias")
        val ciphertext = Base64.decode(ciphertextB64, Base64.NO_WRAP)
        val iv = Base64.decode(ivB64, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
        val plainBytes = cipher.doFinal(ciphertext)
        return String(plainBytes, StandardCharsets.UTF_8)
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val DEFAULT_KEY_ALIAS = "fi_fd_key_aes256_gcm"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val GCM_TAG_BITS = 128
    }
}

class SecurePreferencesManager(
    context: Context,
    private val secretCipher: AesGcmSecretCipher = AndroidKeyStoreAesGcmCipher()
) {

    private val appContext = context.applicationContext
    private val appPrefs = appContext.getSharedPreferences(APP_PREFS_NAME, Context.MODE_PRIVATE)
    private val vaultPrefs = appContext.getSharedPreferences(VAULT_PREFS_NAME, Context.MODE_PRIVATE)

    init {
        runCatching { appContext.deleteSharedPreferences("fi_prefs_fallback") }
    }

    @Volatile private var cachedLanguage: String? = null
    @Volatile private var cachedNotifyMins: Int? = null
    @Volatile private var cachedRho: Double? = null
    @Volatile private var cachedVersion: String? = null
    @Volatile private var cachedFdKey: String? = null
    @Volatile private var cachedBackendUrl: String? = null
    @Volatile private var keystoreErrorPending: Boolean = false

    fun consumeKeystoreError(): Boolean {
        val hadError = keystoreErrorPending
        keystoreErrorPending = false
        return hadError
    }

    fun getLanguage(): String {
        cachedLanguage?.let { return it }
        val defaultLang = if (java.util.Locale.getDefault().language == "ar") "ar" else "en"
        val v = appPrefs.getString("language", defaultLang) ?: defaultLang
        cachedLanguage = v
        return v
    }

    fun setLanguage(lang: String) {
        cachedLanguage = lang
        appPrefs.edit().putString("language", lang).apply()
    }

    fun getNotifyMinutesBefore(): Int {
        cachedNotifyMins?.let { return it }
        val v = appPrefs.getInt("notify_minutes", 30)
        cachedNotifyMins = v
        return v
    }

    fun setNotifyMinutesBefore(minutes: Int) {
        cachedNotifyMins = minutes
        appPrefs.edit().putInt("notify_minutes", minutes).apply()
    }

    fun getChampionRho(): Double {
        cachedRho?.let { return it }
        val v = appPrefs.getFloat("champion_rho", -0.11f).toDouble()
        cachedRho = v
        return v
    }

    fun setChampionRho(rho: Double) {
        cachedRho = rho
        appPrefs.edit().putFloat("champion_rho", rho.toFloat()).apply()
    }

    fun getChampionVersion(): String {
        cachedVersion?.let { return it }
        val v = appPrefs.getString("champion_version", "v1.4-elo-coupled-dc") ?: "v1.4-elo-coupled-dc"
        cachedVersion = v
        return v
    }

    fun setChampionVersion(version: String) {
        cachedVersion = version
        appPrefs.edit().putString("champion_version", version).apply()
    }

    fun getFootballDataApiKey(): String {
        cachedFdKey?.let { return it }
        val ciphertext = vaultPrefs.getString(KEY_FD_CIPHERTEXT, null)
        val iv = vaultPrefs.getString(KEY_FD_IV, null)
        val decrypted = if (!ciphertext.isNullOrBlank() && !iv.isNullOrBlank()) {
            try {
                secretCipher.decrypt(ciphertext, iv).trim()
            } catch (_: Throwable) {
                clearEncryptedSecretOnly()
                keystoreErrorPending = true
                null
            }
        } else {
            null
        }
        val resolved = if (!decrypted.isNullOrEmpty()) decrypted else BuildConfig.FOOTBALL_DATA_API_KEY.trim()
        cachedFdKey = resolved
        return resolved
    }

    fun setFootballDataApiKey(apiKey: String): Boolean {
        val clean = apiKey.trim()
        if (clean.isEmpty()) {
            clearFootballDataApiKey()
            return true
        }
        return try {
            val (ciphertextB64, ivB64) = secretCipher.encrypt(clean)
            vaultPrefs.edit()
                .putString(KEY_FD_CIPHERTEXT, ciphertextB64)
                .putString(KEY_FD_IV, ivB64)
                .apply()
            cachedFdKey = clean
            keystoreErrorPending = false
            true
        } catch (_: Throwable) {
            clearEncryptedSecretOnly()
            cachedFdKey = ""
            keystoreErrorPending = true
            false
        }
    }

    fun clearFootballDataApiKey() {
        cachedFdKey = ""
        clearEncryptedSecretOnly()
    }

    private fun clearEncryptedSecretOnly() {
        vaultPrefs.edit()
            .remove(KEY_FD_CIPHERTEXT)
            .remove(KEY_FD_IV)
            .apply()
    }

    fun getBackendServerUrl(): String {
        cachedBackendUrl?.let { return it }
        val saved = appPrefs.getString("backend_server_url", null)?.trim()
        val resolved = if (!saved.isNullOrEmpty()) saved else BuildConfig.FI_BACKEND_URL.trim()
        cachedBackendUrl = resolved
        return resolved
    }

    fun setBackendServerUrl(url: String) {
        val clean = url.trim()
        cachedBackendUrl = clean
        appPrefs.edit().putString("backend_server_url", clean).apply()
    }

    companion object {
        const val APP_PREFS_NAME = "fi_app_prefs"
        const val VAULT_PREFS_NAME = "fi_keystore_vault"
        const val KEY_FD_CIPHERTEXT = "fd_key_ciphertext"
        const val KEY_FD_IV = "fd_key_iv"
    }
}
