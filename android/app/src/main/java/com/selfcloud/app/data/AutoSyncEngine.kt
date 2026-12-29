package com.selfcloud.app.data

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.documentfile.provider.DocumentFile
import com.selfcloud.app.data.remote.ApiException
import com.selfcloud.app.data.remote.LocalSyncItem
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.io.IOException
import java.security.MessageDigest
import java.text.Normalizer
import java.time.Instant
import kotlin.coroutines.coroutineContext

data class SyncOutcome(
    val success: Boolean,
    val uploaded: Int,
    val failed: Int,
    val skipped: Int,
    val message: String,
)

/**
 * One-way backup sync of the SAF folder selected in Settings:
 *
 *  1. Scan the local tree, canonicalizing names exactly like the server and
 *     computing SHA-256 for every file.
 *  2. Find/create "Mobile Sync / <folder name>" on the server.
 *  3. POST /api/sync/compare (mode=backup) to get missing folders + files to upload.
 *  4. Create folders shallow-first, upload files (overwrite=true for changed ones).
 *
 * Deletions are not propagated: removing a remote file from another device will
 * not delete the local copy, and local deletions leave the server backup intact.
 */
class AutoSyncEngine(
    context: Context,
    private val repository: CloudRepository,
    private val transferManager: TransferManager,
) {
    private val appContext = context.applicationContext
    private val resolver: ContentResolver = appContext.contentResolver

    private data class UploadSource(
        val uri: Uri,
        val size: Long,
        val mimeType: String?,
        val modifiedAt: String?,
    )

    private data class ScanResult(
        val items: List<LocalSyncItem>,
        val sources: Map<String, UploadSource>,
        val duplicates: Int,
    )

    suspend fun sync(settings: AutoSyncState): SyncOutcome = withContext(Dispatchers.IO) {
        val folderUri = settings.folderUri?.let(Uri::parse)
            ?: throw IOException("No auto-sync folder is selected.")
        val rootDoc = DocumentFile.fromTreeUri(appContext, folderUri)
            ?: throw IOException("The selected folder is no longer available. Choose it again in Settings.")
        if (!rootDoc.exists() || !rootDoc.isDirectory) {
            throw IOException("The selected folder is no longer accessible. Choose it again in Settings.")
        }

        // 1. Scan local files/folders.
        val scan = scanTree(rootDoc)
        coroutineContext.ensureActive()

        // 2. Server mirror folders.
        val mirrorName = canonicalSegment(settings.folderName ?: rootDoc.name ?: "Phone folder", "Phone folder")
        val mobileSyncId = findOrCreateFolder("root", "Mobile Sync")
        val mirrorId = findOrCreateFolder(mobileSyncId, mirrorName)

        // 3. Ask the server what is missing or changed.
        val compare = repository.compare(mirrorId, scan.items, mode = "backup")
        coroutineContext.ensureActive()

        // 4. Create folders shallow-first, then upload files.
        val folderIds = HashMap<String, String>()
        folderIds[""] = mirrorId
        compare.folders.forEach { ref -> if (ref.path.isNotBlank() || ref.id.isNotBlank()) folderIds[ref.path] = ref.id }
        val folders = compare.toCreateFolders.sortedWith(
            compareBy({ it.path.count { ch -> ch == '/' } }, { it.path }),
        )
        for (folder in folders) {
            coroutineContext.ensureActive()
            val parentPath = folder.path.substringBeforeLast('/', "")
            val name = folder.path.substringAfterLast('/')
            val created = repository.createFolder(name, folderIds[parentPath] ?: mirrorId)
            folderIds[folder.path] = created.id
        }

        var uploaded = 0
        var failed = 0
        val failedNames = mutableListOf<String>()
        for (plan in compare.toUpload) {
            coroutineContext.ensureActive()
            val source = scan.sources[plan.path.lowercase()] ?: continue
            val parentId = folderIds[plan.parentPath] ?: mirrorId
            val ok = transferManager.uploadForAutoSync(
                uri = source.uri,
                filename = plan.name.ifBlank { plan.path.substringAfterLast('/') },
                mimeType = source.mimeType,
                size = source.size,
                folderId = parentId,
                overwrite = plan.overwrite,
                clientModifiedAt = source.modifiedAt,
            )
            if (ok) {
                uploaded += 1
            } else {
                failed += 1
                failedNames += plan.name
            }
        }

        val skipped = scan.duplicates + compare.conflicts.size
        val message = when {
            failed > 0 -> {
                val names = failedNames.take(2).joinToString(", ")
                val more = if (failedNames.size > 2) "…" else ""
                "$uploaded uploaded, $failed failed ($names$more). $skipped skipped."
            }
            uploaded > 0 -> "$uploaded ${if (uploaded == 1) "file" else "files"} uploaded to “$mirrorName”. $skipped skipped."
            else -> "Everything is up to date. $skipped skipped."
        }
        SyncOutcome(success = failed == 0, uploaded = uploaded, failed = failed, skipped = skipped, message = message)
    }

    // ---- Scanning -----------------------------------------------------------

    private suspend fun scanTree(root: DocumentFile): ScanResult {
        val items = mutableListOf<LocalSyncItem>()
        val sources = LinkedHashMap<String, UploadSource>()
        val folderKeys = HashSet<String>()
        var duplicateCount = 0

        suspend fun visit(directory: DocumentFile, prefix: String) {
            coroutineContext.ensureActive()
            val children = try {
                directory.listFiles()
            } catch (e: SecurityException) {
                throw IOException("Folder access was revoked. Choose the auto-sync folder again in Settings.", e)
            }
            for (child in children) {
                coroutineContext.ensureActive()
                val rawName = child.name ?: continue
                val segment = canonicalSegment(rawName, "item")
                val path = if (prefix.isEmpty()) segment else "$prefix/$segment"
                val key = path.lowercase()
                if (child.isDirectory) {
                    if (folderKeys.contains(key) || sources.containsKey(key)) {
                        duplicateCount += 1
                        continue
                    }
                    folderKeys.add(key)
                    items.add(LocalSyncItem(path = path, type = "folder"))
                    guardLimit(items.size)
                    visit(child, path)
                } else if (child.isFile) {
                    if (folderKeys.contains(key) || sources.containsKey(key)) {
                        duplicateCount += 1
                        continue
                    }
                    val size = child.length().let { if (it < 0L) 0L else it }
                    val lastModified = child.lastModified().takeIf { it > 0L }
                    val modifiedIso = lastModified?.let { Instant.ofEpochMilli(it).toString() }
                    val hash = try {
                        sha256(child.uri)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        null // server falls back to size + modifiedAt; upload will report a readable error if unreadable
                    }
                    val mime = resolver.getType(child.uri)
                        ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(segment.substringAfterLast('.', "").lowercase())
                    items.add(LocalSyncItem(path = path, type = "file", hash = hash, size = size, modifiedAt = modifiedIso))
                    sources[key] = UploadSource(child.uri, size, mime, modifiedIso)
                    guardLimit(items.size)
                }
            }
        }

        visit(root, "")
        return ScanResult(items, sources, duplicateCount)
    }

    private fun guardLimit(count: Int) {
        if (count > MAX_ITEMS) {
            throw IOException("This folder has more than $MAX_ITEMS items. Choose a smaller folder for auto-sync.")
        }
    }

    private suspend fun sha256(uri: Uri): String {
        val input = resolver.openInputStream(uri) ?: throw IOException("Cannot read local file.")
        input.use { stream ->
            val digest = MessageDigest.getInstance("SHA-256")
            val buffer = ByteArray(64 * 1024)
            while (true) {
                coroutineContext.ensureActive()
                val read = stream.read(buffer)
                if (read == -1) break
                digest.update(buffer, 0, read)
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }

    // ---- Server folder helpers ---------------------------------------------

    private suspend fun findFolder(parentId: String, name: String): String? {
        val listing = repository.listFiles(folderId = parentId, type = "folder", sort = "name", order = "asc", limit = 500)
        return listing.items.firstOrNull { it.name.equals(name, ignoreCase = true) }?.id
    }

    /**
     * Reuse a folder with this name, or create it. If a FILE already occupies
     * the name, try "Name (1)", "Name (2)"… on subsequent runs the existing
     * numbered folder is found and reused, keeping the mirror stable.
     */
    private suspend fun findOrCreateFolder(parentId: String, name: String): String {
        findFolder(parentId, name)?.let { return it }
        for (index in 0..20) {
            val candidate = if (index == 0) name else "$name ($index)"
            try {
                return repository.createFolder(candidate, parentId).id
            } catch (e: ApiException) {
                if (e.code != "name_conflict") throw e
                findFolder(parentId, candidate)?.let { return it }
            }
        }
        throw ApiException("folder_conflict", "Could not create the server folder “$name”.")
    }

    /**
     * Match the server's name sanitizer so local paths line up with remote paths:
     * Unicode NFC, no control characters, trimmed, no trailing dots/spaces, and
     * no path separators. (Android allows "\" in filenames; the server does not.)
     */
    private fun canonicalSegment(raw: String, fallback: String): String {
        var value = Normalizer.normalize(raw, Normalizer.Form.NFC)
            // eslint-disable-next-line no-control-regex
            .replace(Regex("[\\u0000-\\u001f\\u007f]"), "")
            .trim()
            .trimEnd('.', ' ')
            .replace('\\', '_')
            .replace('/', '_')
        if (value.isEmpty() || value == "." || value == "..") value = fallback
        if (value.length > 200) value = value.take(200).trimEnd('.', ' ')
        return value
    }

    companion object {
        private const val MAX_ITEMS = 5000
    }
}
