package com.selfcloud.app.data

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Stores the server URL, username and bearer token in EncryptedSharedPreferences
 * (AES-256-GCM values, keys protected by the Android Keystore).
 */
class SecureStore(context: Context) {
    private val prefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(context.applicationContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context.applicationContext,
            PREFS_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    val baseUrl: String? get() = prefs.getString(KEY_BASE_URL, null)?.takeIf { it.isNotBlank() }
    val username: String? get() = prefs.getString(KEY_USERNAME, null)?.takeIf { it.isNotBlank() }
    val phone: String? get() = prefs.getString(KEY_PHONE, null)?.takeIf { it.isNotBlank() }
    val token: String? get() = prefs.getString(KEY_TOKEN, null)?.takeIf { it.isNotBlank() }
    val userId: Long get() = prefs.getLong(KEY_USER_ID, 0L)
    val tokenExpiresAt: String? get() = prefs.getString(KEY_EXPIRES_AT, null)

    val isLoggedIn: Boolean
        get() = !baseUrl.isNullOrBlank() && !username.isNullOrBlank() && !token.isNullOrBlank()

    fun saveSession(
        baseUrl: String,
        username: String,
        token: String,
        userId: Long,
        expiresAt: String?,
        phone: String? = null,
    ) {
        prefs.edit()
            .putString(KEY_BASE_URL, baseUrl)
            .putString(KEY_USERNAME, username)
            .putString(KEY_TOKEN, token)
            .putLong(KEY_USER_ID, userId)
            .putString(KEY_EXPIRES_AT, expiresAt)
            .apply {
                if (phone.isNullOrBlank()) remove(KEY_PHONE) else putString(KEY_PHONE, phone)
            }
            .apply()
    }

    /** Keeps the cached profile in sync after PATCH /api/auth/me or GET /api/auth/me. */
    fun saveProfile(username: String, phone: String?) {
        prefs.edit()
            .putString(KEY_USERNAME, username)
            .apply {
                if (phone.isNullOrBlank()) remove(KEY_PHONE) else putString(KEY_PHONE, phone)
            }
            .apply()
    }

    /** Removes only the session token; the last server URL/username stay prefilled on the login screen. */
    fun clearSession() {
        prefs.edit()
            .remove(KEY_TOKEN)
            .remove(KEY_USER_ID)
            .remove(KEY_EXPIRES_AT)
            .remove(KEY_PHONE)
            .apply()
    }

    private companion object {
        const val PREFS_NAME = "selfcloud_secure_prefs"
        const val KEY_BASE_URL = "base_url"
        const val KEY_USERNAME = "username"
        const val KEY_PHONE = "phone"
        const val KEY_TOKEN = "token"
        const val KEY_USER_ID = "user_id"
        const val KEY_EXPIRES_AT = "expires_at"
    }
}
