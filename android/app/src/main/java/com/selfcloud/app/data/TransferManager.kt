package com.selfcloud.app.data

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.selfcloud.app.data.local.TransferDirection
import com.selfcloud.app.data.local.TransferEntity
import com.selfcloud.app.data.local.TransferSource
import com.selfcloud.app.data.local.TransferStatus
import com.selfcloud.app.data.remote.ApiItem
import com.selfcloud.app.data.remote.toUserMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.time.Instant
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Application-scoped upload/download queue. Progress and history live in Room,
 * so the UI simply observes [transfers]. Manual uploads run one at a time with
 * a global mutex (queued files show as Pending); auto-sync uploads share it.
 */
class TransferManager(
    context: Context,
    private val repository: CloudRepository,
    private val dao: com.selfcloud.app.data.local.TransferDao,
) {
    private val appContext = context.applicationContext
    private val resolver: ContentResolver = appContext.contentResolver
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val uploadMutex = Mutex()
    private val jobs = CopyOnWriteArrayList<Job>()

    val transfers: StateFlow<List<TransferEntity>> =
        dao.observeAll().stateIn(scope, SharingStarted.Eagerly, emptyList())

    /** Emits after a batch (or single auto-sync upload) finishes, so the browser can refresh. */
    val uploadsCompleted = MutableSharedFlow<Unit>(extraBufferCapacity = 16)

    init {
        scope.launch {
            dao.failInterrupted("Interrupted when the app closed.")
            dao.pruneOldSynced(System.currentTimeMillis() - 48L * 60L * 60L * 1000L)
        }
    }

    private data class UploadTask(
        val id: String,
        val uri: Uri,
        val filename: String,
        val mimeType: String?,
        val size: Long,
        val folderId: String,
        val overwrite: Boolean,
        val clientModifiedAt: String?,
        val source: String,
        val createdAt: Long,
        val preexisting: Boolean = false,
    )

    // ---- Manual uploads -----------------------------------------------------

    /** Queue one or more content URIs for the current folder. Safe to call from the main thread. */
    fun enqueueManualUploads(uris: List<Uri>, folderId: String) {
        if (uris.isEmpty()) return
        launchTracked {
            val tasks = uris.map { uri -> buildManualTask(uri, folderId) }
            // Insert every row first so queued files immediately show as Pending.
            dao.upsertAll(tasks.map { it.toEntity(TransferStatus.PENDING, 0, 0L, null) })
            uploadMutex.withLock {
                var anySuccess = false
                for (task in tasks) {
                    if (uploadTask(task)) anySuccess = true
                }
                if (anySuccess) uploadsCompleted.tryEmit(Unit)
            }
        }
    }

    fun retry(transferId: String) {
        launchTracked {
            val entity = dao.findById(transferId) ?: return@launchTracked
            if (entity.direction != TransferDirection.UPLOAD || !entity.isFinished || entity.status == TransferStatus.SYNCED) return@launchTracked
            val uri = entity.localUri?.let(Uri::parse) ?: return@launchTracked
            val task = UploadTask(
                id = entity.id,
                uri = uri,
                filename = entity.name,
                mimeType = entity.mimeType,
                size = entity.bytesTotal,
                folderId = entity.folderId ?: "root",
                overwrite = entity.overwrite,
                clientModifiedAt = entity.clientModifiedAt,
                source = entity.source,
                createdAt = entity.createdAt,
                preexisting = true,
            )
            dao.upsert(entity.copy(status = TransferStatus.PENDING, progress = 0, bytesDone = 0L, error = null, updatedAt = System.currentTimeMillis()))
            uploadMutex.withLock {
                if (uploadTask(task)) uploadsCompleted.tryEmit(Unit)
            }
        }
    }

    fun dismiss(transferId: String) {
        launchTracked {
            val entity = dao.findById(transferId) ?: return@launchTracked
            if (entity.status == TransferStatus.FAILED || entity.status == TransferStatus.SYNCED) {
                dao.deleteById(transferId)
            }
        }
    }

    fun clearFinished() {
        launchTracked { dao.clearFinished() }
    }

    /** Cancel queued uploads and wipe activity history (used on logout). */
    fun cancelAndClearAll() {
        jobs.forEach { it.cancel() }
        jobs.clear()
        scope.launch {
            dao.deleteAll()
            uploadMutex.withLock { /* wait for an in-flight task to unwind */ }
        }
    }

    // ---- Auto-sync upload (suspending, called from AutoSyncEngine) ---------

    suspend fun uploadForAutoSync(
        uri: Uri,
        filename: String,
        mimeType: String?,
        size: Long,
        folderId: String,
        overwrite: Boolean,
        clientModifiedAt: String?,
    ): Boolean {
        val task = UploadTask(
            id = UUID.randomUUID().toString(),
            uri = uri,
            filename = filename,
            mimeType = mimeType,
            size = size,
            folderId = folderId,
            overwrite = overwrite,
            clientModifiedAt = clientModifiedAt,
            source = TransferSource.AUTO_SYNC,
            createdAt = System.currentTimeMillis(),
        )
        dao.upsert(task.toEntity(TransferStatus.PENDING, 0, 0L, null))
        val ok = uploadMutex.withLock { uploadTask(task) }
        if (ok) uploadsCompleted.tryEmit(Unit)
        return ok
    }

    private fun buildManualTask(uri: Uri, folderId: String): UploadTask {
        val meta = readMetadata(uri)
        return UploadTask(
            id = UUID.randomUUID().toString(),
            uri = uri,
            filename = meta.name,
            mimeType = meta.mimeType,
            size = meta.size,
            folderId = folderId,
            overwrite = false,
            clientModifiedAt = meta.lastModified?.let { Instant.ofEpochMilli(it).toString() },
            source = TransferSource.MANUAL,
            createdAt = System.currentTimeMillis(),
        )
    }

    private data class FileMetadata(
        val name: String,
        val size: Long,
        val mimeType: String?,
        val lastModified: Long?,
    )

    private fun readMetadata(uri: Uri): FileMetadata {
        var name = uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "file"
        var size = -1L
        var lastModified: Long? = null
        try {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex) ?: name
                    if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex)
                }
            }
        } catch (_: Exception) {
            // Fall back to path-derived name and chunked upload.
        }
        try {
            resolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_LAST_MODIFIED), null, null, null)?.use { cursor ->
                if (cursor.moveToFirst() && !cursor.isNull(0)) lastModified = cursor.getLong(0)
            }
        } catch (_: Exception) {
            // Provider does not expose last_modified; server time will be used.
        }
        val mime = resolver.getType(uri) ?: MimeTypeMap.getSingleton()
            .getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        return FileMetadata(name, size, mime, lastModified)
    }

    private fun UploadTask.toEntity(status: String, progress: Int, bytesDone: Long, error: String?): TransferEntity =
        TransferEntity(
            id = id,
            name = filename,
            direction = TransferDirection.UPLOAD,
            status = status,
            progress = progress,
            bytesTotal = size.coerceAtLeast(0L),
            bytesDone = bytesDone,
            error = error,
            folderId = folderId,
            mimeType = mimeType,
            localUri = uri.toString(),
            source = source,
            overwrite = overwrite,
            clientModifiedAt = clientModifiedAt,
            createdAt = createdAt,
            updatedAt = System.currentTimeMillis(),
        )

    private suspend fun uploadTask(task: UploadTask): Boolean {
        dao.updateProgress(task.id, TransferStatus.UPLOADING, 0, 0L, task.size, task.mimeType, null)
        val progressChannel = Channel<Pair<Long, Long>>(Channel.CONFLATED)
        val consumer = scope.launch {
            for ((done, total) in progressChannel) {
                val totalBytes = if (total > 0) total else task.size
                val pct = if (totalBytes > 0) ((done * 100L) / totalBytes).toInt().coerceIn(0, 100) else 0
                dao.updateProgress(
                    id = task.id,
                    status = TransferStatus.UPLOADING,
                    progress = pct,
                    bytesDone = done,
                    bytesTotal = totalBytes,
                    mimeType = task.mimeType,
                    error = null,
                )
                delay(70L) // conflated channel keeps only the newest progress value
            }
        }
        return try {
            dao.updateProgress(task.id, TransferStatus.UPLOADING, 0, 0L, task.size, task.mimeType, null)
            val item = repository.uploadUri(
                uri = task.uri,
                filename = task.filename,
                mimeType = task.mimeType,
                size = task.size,
                folderId = task.folderId,
                overwrite = task.overwrite,
                clientModifiedAt = task.clientModifiedAt,
            ) { done, total -> progressChannel.trySend(done to total) }
            progressChannel.close()
            consumer.join()
            val totalBytes = if (task.size > 0) task.size else item.size
            dao.updateProgress(
                id = task.id,
                status = TransferStatus.SYNCED,
                progress = 100,
                bytesDone = totalBytes,
                bytesTotal = totalBytes,
                mimeType = item.mimeType ?: task.mimeType,
                error = null,
            )
            true
        } catch (e: CancellationException) {
            progressChannel.close()
            consumer.cancel()
            throw e
        } catch (e: Exception) {
            progressChannel.close()
            consumer.join()
            dao.updateProgress(
                id = task.id,
                status = TransferStatus.FAILED,
                progress = 0,
                bytesDone = 0L,
                bytesTotal = task.size,
                mimeType = task.mimeType,
                error = e.toUserMessage(),
            )
            false
        }
    }

    // ---- Downloads (recorded in Activity; progress shown in real time) -----

    suspend fun downloadToUri(item: ApiItem, destination: Uri): Boolean =
        downloadInternal(item, item.name, TransferSource.MANUAL) { onProgress ->
            repository.downloadToUri(item, destination, onProgress)
        }

    suspend fun downloadForPreview(item: ApiItem, destination: File): Boolean =
        downloadInternal(item, "Preview: ${item.name}", TransferSource.PREVIEW) { onProgress ->
            repository.downloadToFile(item, destination, onProgress)
        }

    private suspend fun downloadInternal(
        item: ApiItem,
        displayName: String,
        source: String,
        perform: suspend (onProgress: (Long, Long) -> Unit) -> Unit,
    ): Boolean {
        val id = UUID.randomUUID().toString()
        val now = System.currentTimeMillis()
        dao.upsert(
            TransferEntity(
                id = id,
                name = displayName,
                direction = TransferDirection.DOWNLOAD,
                status = TransferStatus.DOWNLOADING,
                progress = 0,
                bytesTotal = item.size,
                bytesDone = 0L,
                folderId = item.parentId,
                mimeType = item.mimeType,
                itemId = item.id,
                source = source,
                createdAt = now,
                updatedAt = now,
            ),
        )
        val progressChannel = Channel<Pair<Long, Long>>(Channel.CONFLATED)
        val consumer = scope.launch {
            for ((done, total) in progressChannel) {
                val totalBytes = if (total > 0) total else item.size
                val pct = if (totalBytes > 0) ((done * 100L) / totalBytes).toInt().coerceIn(0, 100) else 0
                dao.updateProgress(id, TransferStatus.DOWNLOADING, pct, done, totalBytes, item.mimeType, null)
                delay(70L)
            }
        }
        return try {
            perform { done, total -> progressChannel.trySend(done to total) }
            progressChannel.close()
            consumer.join()
            val totalBytes = item.size.coerceAtLeast(0L)
            dao.updateProgress(id, TransferStatus.SYNCED, 100, totalBytes, totalBytes, item.mimeType, null)
            true
        } catch (e: CancellationException) {
            progressChannel.close()
            consumer.cancel()
            dao.updateProgress(id, TransferStatus.FAILED, 0, 0L, item.size, item.mimeType, "Cancelled.")
            throw e
        } catch (e: Exception) {
            progressChannel.close()
            consumer.join()
            dao.updateProgress(id, TransferStatus.FAILED, 0, 0L, item.size, item.mimeType, e.toUserMessage())
            false
        }
    }

    private fun launchTracked(block: suspend () -> Unit) {
        val job = scope.launch { block() }
        jobs.add(job)
        job.invokeOnCompletion { jobs.remove(job) }
    }
}
