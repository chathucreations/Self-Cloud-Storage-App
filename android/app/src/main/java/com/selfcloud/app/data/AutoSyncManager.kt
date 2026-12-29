package com.selfcloud.app.data

import android.content.Context
import android.net.Uri
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.selfcloud.app.work.AutoSyncWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.TimeUnit

data class AutoSyncState(
    val enabled: Boolean = false,
    val folderUri: String? = null,
    val folderName: String? = null,
    val wifiOnly: Boolean = true,
    val isSyncing: Boolean = false,
    val lastSyncAt: Long? = null,
    val lastSyncSuccess: Boolean? = null,
    val lastSyncMessage: String? = null,
    val lastUploadedCount: Int = 0,
)

/**
 * Persists auto-sync preferences and owns WorkManager scheduling.
 * The selected folder is mirrored one-way (phone -> server) under
 * "Mobile Sync / <selected folder name>" on the server.
 */
class AutoSyncManager(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(readState())
    val state: StateFlow<AutoSyncState> = _state.asStateFlow()

    private fun readState(): AutoSyncState = AutoSyncState(
        enabled = prefs.getBoolean(KEY_ENABLED, false),
        folderUri = prefs.getString(KEY_FOLDER_URI, null),
        folderName = prefs.getString(KEY_FOLDER_NAME, null),
        wifiOnly = prefs.getBoolean(KEY_WIFI_ONLY, true),
        isSyncing = false,
        lastSyncAt = prefs.getLong(KEY_LAST_SYNC_AT, 0L).takeIf { it > 0L },
        lastSyncSuccess = if (prefs.contains(KEY_LAST_SUCCESS)) prefs.getBoolean(KEY_LAST_SUCCESS, false) else null,
        lastSyncMessage = prefs.getString(KEY_LAST_MESSAGE, null),
        lastUploadedCount = prefs.getInt(KEY_LAST_UPLOADED, 0),
    )

    @Synchronized
    private fun update(transform: (AutoSyncState) -> AutoSyncState) {
        val next = transform(_state.value)
        _state.value = next
        // isSyncing is deliberately never persisted as true, so a killed
        // process can never leave the UI stuck in a "syncing" state.
        prefs.edit()
            .putBoolean(KEY_ENABLED, next.enabled)
            .putString(KEY_FOLDER_URI, next.folderUri)
            .putString(KEY_FOLDER_NAME, next.folderName)
            .putBoolean(KEY_WIFI_ONLY, next.wifiOnly)
            .putBoolean(KEY_LAST_SUCCESS, next.lastSyncSuccess ?: false)
            .putLong(KEY_LAST_SYNC_AT, next.lastSyncAt ?: 0L)
            .putString(KEY_LAST_MESSAGE, next.lastSyncMessage)
            .putInt(KEY_LAST_UPLOADED, next.lastUploadedCount)
            .apply()
    }

    /** Persist a newly selected SAF tree and start 15-minute periodic sync. */
    fun enable(folderUri: Uri, folderName: String) {
        update {
            it.copy(
                enabled = true,
                folderUri = folderUri.toString(),
                folderName = folderName,
                lastSyncMessage = null,
                lastSyncSuccess = null,
                lastUploadedCount = 0,
            )
        }
        schedulePeriodic()
        runNow()
    }

    fun disable() {
        update { it.copy(enabled = false, isSyncing = false) }
        val wm = WorkManager.getInstance(appContext)
        wm.cancelUniqueWork(PERIODIC_WORK)
        wm.cancelUniqueWork(IMMEDIATE_WORK)
    }

    fun setWifiOnly(value: Boolean) {
        update { it.copy(wifiOnly = value) }
        if (_state.value.enabled) schedulePeriodic()
    }

    fun ensureScheduled() {
        if (_state.value.enabled && !_state.value.folderUri.isNullOrBlank()) schedulePeriodic()
    }

    fun schedulePeriodic() {
        val current = _state.value
        if (!current.enabled || current.folderUri.isNullOrBlank()) return
        val request = PeriodicWorkRequestBuilder<AutoSyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints(current.wifiOnly))
            .build()
        WorkManager.getInstance(appContext)
            .enqueueUniquePeriodicWork(PERIODIC_WORK, ExistingPeriodicWorkPolicy.UPDATE, request)
    }

    /** Ask WorkManager to run a one-off sync now (still subject to the network constraint). */
    fun runNow() {
        val current = _state.value
        if (!current.enabled || current.folderUri.isNullOrBlank()) return
        val request = OneTimeWorkRequestBuilder<AutoSyncWorker>()
            .setConstraints(constraints(current.wifiOnly))
            .build()
        WorkManager.getInstance(appContext)
            .enqueueUniqueWork(IMMEDIATE_WORK, ExistingWorkPolicy.REPLACE, request)
    }

    private fun constraints(wifiOnly: Boolean): Constraints =
        Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()

    fun setSyncing(value: Boolean) = update { it.copy(isSyncing = value) }

    fun recordResult(success: Boolean, message: String, uploaded: Int) = update {
        it.copy(
            lastSyncAt = System.currentTimeMillis(),
            lastSyncSuccess = success,
            lastSyncMessage = message,
            lastUploadedCount = uploaded,
        )
    }

    companion object {
        const val PERIODIC_WORK = "selfcloud_auto_sync_periodic"
        const val IMMEDIATE_WORK = "selfcloud_auto_sync_now"
        private const val PREFS_NAME = "selfcloud_autosync"
        private const val KEY_ENABLED = "enabled"
        private const val KEY_FOLDER_URI = "folder_uri"
        private const val KEY_FOLDER_NAME = "folder_name"
        private const val KEY_WIFI_ONLY = "wifi_only"
        private const val KEY_LAST_SYNC_AT = "last_sync_at"
        private const val KEY_LAST_SUCCESS = "last_sync_success"
        private const val KEY_LAST_MESSAGE = "last_sync_message"
        private const val KEY_LAST_UPLOADED = "last_sync_uploaded"
    }
}
