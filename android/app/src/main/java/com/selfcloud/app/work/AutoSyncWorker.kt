package com.selfcloud.app.work

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.selfcloud.app.SelfCloudApplication
import com.selfcloud.app.data.remote.ApiException
import com.selfcloud.app.data.remote.toUserMessage
import kotlinx.coroutines.CancellationException
import java.io.IOException

/** Periodic / on-demand background backup worker driven by WorkManager. */
class AutoSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val app = applicationContext as? SelfCloudApplication ?: return Result.failure()
        val container = app.container
        val manager = container.autoSyncManager
        val settings = manager.state.value

        if (!settings.enabled || settings.folderUri.isNullOrBlank()) return Result.success()
        if (!container.secureStore.isLoggedIn) {
            manager.recordResult(false, "Not signed in. Open SelfCloud and sign in again.", 0)
            return Result.success()
        }

        manager.setSyncing(true)
        return try {
            val outcome = container.autoSyncEngine.sync(settings)
            manager.recordResult(outcome.success, outcome.message, outcome.uploaded)
            Result.success()
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            manager.recordResult(false, e.message, 0)
            // Auth/config/validation problems will not fix themselves by retrying immediately.
            Result.success()
        } catch (e: IOException) {
            manager.recordResult(false, e.toUserMessage(), 0)
            Result.retry()
        } catch (e: Exception) {
            manager.recordResult(false, e.toUserMessage(), 0)
            Result.success()
        } finally {
            manager.setSyncing(false)
        }
    }
}
