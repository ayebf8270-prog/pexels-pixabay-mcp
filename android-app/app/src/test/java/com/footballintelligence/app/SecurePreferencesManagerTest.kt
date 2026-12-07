package com.footballintelligence.app

import android.content.Context
import android.util.Base64
import androidx.test.core.app.ApplicationProvider
import com.footballintelligence.app.data.local.AesGcmSecretCipher
import com.footballintelligence.app.data.local.SecurePreferencesManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.nio.charset.StandardCharsets
import java.security.GeneralSecurityException
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SecurePreferencesManagerTest {

    private lateinit var context: Context

    private class InMemoryAes256GcmCipher(
        var failOnEncrypt: Boolean = false,
        var failOnDecrypt: Boolean = false
    ) : AesGcmSecretCipher {
        private val secretKey: SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey()
        private val rng = SecureRandom()

        override fun encrypt(plaintext: String): Pair<String, String> {
            if (failOnEncrypt) throw GeneralSecurityException("Keystore unavailable")
            val iv = ByteArray(12).also { rng.nextBytes(it) }
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
            val encrypted = cipher.doFinal(plaintext.toByteArray(StandardCharsets.UTF_8))
            return Base64.encodeToString(encrypted, Base64.NO_WRAP) to
                Base64.encodeToString(iv, Base64.NO_WRAP)
        }

        override fun decrypt(ciphertextB64: String, ivB64: String): String {
            if (failOnDecrypt) throw GeneralSecurityException("Keystore key invalidated")
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val iv = Base64.decode(ivB64, Base64.NO_WRAP)
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
            val plain = cipher.doFinal(Base64.decode(ciphertextB64, Base64.NO_WRAP))
            return String(plain, StandardCharsets.UTF_8)
        }
    }

    @Before
    fun resetPrefs() {
        context = ApplicationProvider.getApplicationContext()
        context.getSharedPreferences(SecurePreferencesManager.VAULT_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit()
        context.getSharedPreferences(SecurePreferencesManager.APP_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun storesOnlyCiphertextAndIvWithAesGcmAndNoPlaintextFallback() {
        val cipher = InMemoryAes256GcmCipher()
        val mgr = SecurePreferencesManager(context, cipher)
        val rawKey = "fd_live_secret_token_9988"

        assertTrue(mgr.setFootballDataApiKey(rawKey))

        val vault = context.getSharedPreferences(SecurePreferencesManager.VAULT_PREFS_NAME, Context.MODE_PRIVATE)
        assertEquals(setOf(SecurePreferencesManager.KEY_FD_CIPHERTEXT, SecurePreferencesManager.KEY_FD_IV), vault.all.keys)
        val storedCt = vault.getString(SecurePreferencesManager.KEY_FD_CIPHERTEXT, null)
        val storedIv = vault.getString(SecurePreferencesManager.KEY_FD_IV, null)
        assertFalse(storedCt.isNullOrBlank())
        assertFalse(storedIv.isNullOrBlank())
        assertFalse(storedCt!!.contains(rawKey))
        assertEquals(12, Base64.decode(storedIv, Base64.NO_WRAP).size)

        // Fresh manager instance decrypts successfully
        val mgrReloaded = SecurePreferencesManager(context, cipher)
        assertEquals(rawKey, mgrReloaded.getFootballDataApiKey())
        assertFalse(mgrReloaded.consumeKeystoreError())
    }

    @Test
    fun keystoreFailureDeletesStoredSecretAndReportsErrorWithoutFallback() {
        val cipher = InMemoryAes256GcmCipher()
        val mgr = SecurePreferencesManager(context, cipher)
        assertTrue(mgr.setFootballDataApiKey("fd_secret_abc"))

        cipher.failOnDecrypt = true
        val failingMgr = SecurePreferencesManager(context, cipher)
        val readBack = failingMgr.getFootballDataApiKey()
        assertTrue(failingMgr.consumeKeystoreError())
        assertFalse(readBack == "fd_secret_abc")

        val vault = context.getSharedPreferences(SecurePreferencesManager.VAULT_PREFS_NAME, Context.MODE_PRIVATE)
        assertNull(vault.getString(SecurePreferencesManager.KEY_FD_CIPHERTEXT, null))
        assertNull(vault.getString(SecurePreferencesManager.KEY_FD_IV, null))

        cipher.failOnEncrypt = true
        assertFalse(failingMgr.setFootballDataApiKey("new_secret_xyz"))
        assertTrue(failingMgr.consumeKeystoreError())
        assertNull(vault.getString(SecurePreferencesManager.KEY_FD_CIPHERTEXT, null))
    }
}
