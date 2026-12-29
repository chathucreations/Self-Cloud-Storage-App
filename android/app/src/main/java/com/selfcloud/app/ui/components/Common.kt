package com.selfcloud.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.InsertDriveFile
import androidx.compose.material.icons.rounded.Archive
import androidx.compose.material.icons.rounded.CloudDone
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudQueue
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.Movie
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.PictureAsPdf
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import coil.request.ImageRequest
import com.selfcloud.app.data.local.TransferDirection
import com.selfcloud.app.data.local.TransferEntity
import com.selfcloud.app.data.local.TransferStatus
import com.selfcloud.app.ui.theme.LocalStatusPalette
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// -----------------------------------------------------------------------------
// Sync status model
// -----------------------------------------------------------------------------

enum class SyncUiStatus { SYNCED, PENDING, UPLOADING, FAILED }

private data class BadgeStyle(val fg: Color, val bg: Color, val icon: ImageVector, val label: String)

/** Compact status pill: Synced / Uploading 42% / Pending / Failed. */
@Composable
fun SyncBadge(status: SyncUiStatus, progress: Int? = null, modifier: Modifier = Modifier) {
    val palette = LocalStatusPalette.current
    val style = when (status) {
        SyncUiStatus.SYNCED -> BadgeStyle(palette.synced, palette.syncedContainer, Icons.Rounded.CloudDone, "Synced")
        SyncUiStatus.UPLOADING -> BadgeStyle(
            palette.uploading, palette.uploadingContainer, Icons.Rounded.CloudUpload,
            if (progress != null) "Uploading $progress%" else "Uploading",
        )
        SyncUiStatus.PENDING -> BadgeStyle(palette.pending, palette.pendingContainer, Icons.Rounded.Schedule, "Pending")
        SyncUiStatus.FAILED -> BadgeStyle(palette.failed, palette.failedContainer, Icons.Rounded.CloudOff, "Failed")
    }
    Row(
        modifier = modifier.clip(RoundedCornerShape(50)).background(style.bg).padding(horizontal = 7.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(style.icon, contentDescription = null, tint = style.fg, modifier = Modifier.size(12.dp))
        Spacer(Modifier.width(4.dp))
        Text(style.label, style = MaterialTheme.typography.labelSmall, color = style.fg, fontWeight = FontWeight.Medium)
    }
}

// -----------------------------------------------------------------------------
// File type visuals
// -----------------------------------------------------------------------------

data class FileVisual(val icon: ImageVector, val tint: Color)

private val ARCHIVE_EXTENSIONS = setOf("zip", "rar", "7z", "tar", "gz", "bz2", "xz")
private val TEXT_EXTENSIONS = setOf("txt", "md", "csv", "json", "xml", "log", "yml", "yaml", "ini", "conf")
private val DOC_EXTENSIONS = setOf("doc", "docx", "xls", "xlsx", "ppt", "pptx", "rtf", "odt", "ods", "odp")

fun fileExtension(name: String): String = name.substringAfterLast('.', "").lowercase(Locale.ROOT)

@Composable
fun fileVisual(name: String, mimeType: String?, isFolder: Boolean): FileVisual {
    if (isFolder) return FileVisual(Icons.Rounded.Folder, MaterialTheme.colorScheme.primary)
    val mime = mimeType.orEmpty().lowercase(Locale.ROOT)
    val ext = fileExtension(name)
    return when {
        mime.startsWith("image/") -> FileVisual(Icons.Rounded.Image, Color(0xFF0891B2))
        mime == "application/pdf" || ext == "pdf" -> FileVisual(Icons.Rounded.PictureAsPdf, Color(0xFFEF4444))
        mime.startsWith("video/") -> FileVisual(Icons.Rounded.Movie, Color(0xFF8B5CF6))
        mime.startsWith("audio/") -> FileVisual(Icons.Rounded.MusicNote, Color(0xFFEC4899))
        ext in ARCHIVE_EXTENSIONS -> FileVisual(Icons.Rounded.Archive, Color(0xFFD97706))
        mime.startsWith("text/") || ext in TEXT_EXTENSIONS || ext in DOC_EXTENSIONS ->
            FileVisual(Icons.Rounded.Description, Color(0xFF3B82F6))
        else -> FileVisual(Icons.AutoMirrored.Rounded.InsertDriveFile, Color(0xFF64748B))
    }
}

fun friendlyTypeLabel(name: String, mimeType: String?, isFolder: Boolean): String {
    if (isFolder) return "Folder"
    val mime = mimeType.orEmpty().lowercase(Locale.ROOT)
    val ext = fileExtension(name)
    return when {
        mime.startsWith("image/") -> "Image"
        mime == "application/pdf" || ext == "pdf" -> "PDF document"
        mime.startsWith("video/") -> "Video"
        mime.startsWith("audio/") -> "Audio"
        ext in ARCHIVE_EXTENSIONS -> "Archive"
        mime.startsWith("text/") || ext in TEXT_EXTENSIONS -> "Text file"
        ext in DOC_EXTENSIONS -> "${ext.uppercase(Locale.ROOT)} document"
        ext.isNotBlank() -> "${ext.uppercase(Locale.ROOT)} file"
        else -> "File"
    }
}

/**
 * Square icon tile with a type-tinted background. When [thumbUrl] is present an
 * authenticated thumbnail (Coil, shared OkHttp client) fades in over the icon and
 * the icon remains as the loading/error fallback.
 */
@Composable
fun FileLeading(
    name: String,
    mimeType: String?,
    isFolder: Boolean,
    thumbUrl: String? = null,
    size: Dp = 44.dp,
    corner: Dp = 12.dp,
) {
    val visual = fileVisual(name, mimeType, isFolder)
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(corner))
            .background(visual.tint.copy(alpha = 0.14f)),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = visual.icon,
            contentDescription = friendlyTypeLabel(name, mimeType, isFolder),
            tint = visual.tint,
            modifier = Modifier.size(size * 0.52f),
        )
        if (thumbUrl != null) {
            AsyncImage(
                model = ImageRequest.Builder(LocalContext.current).data(thumbUrl).crossfade(true).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize().clip(RoundedCornerShape(corner)),
            )
        }
    }
}

// -----------------------------------------------------------------------------
// Formatting helpers
// -----------------------------------------------------------------------------

fun formatBytes(bytes: Long): String {
    if (bytes < 1024L) return "$bytes B"
    val units = listOf("KB", "MB", "GB", "TB")
    var value = bytes.toDouble() / 1024.0
    var unit = 0
    while (value >= 1024.0 && unit < units.lastIndex) {
        value /= 1024.0
        unit += 1
    }
    val pattern = when {
        value >= 100 -> "%.0f %s"
        value >= 10 -> "%.1f %s"
        else -> "%.2f %s"
    }
    return String.format(Locale.US, pattern, value, units[unit])
}

fun parseInstantOrNull(iso: String?): Instant? {
    if (iso.isNullOrBlank()) return null
    return try {
        OffsetDateTime.parse(iso).toInstant()
    } catch (_: Exception) {
        try {
            Instant.parse(iso)
        } catch (_: Exception) {
            null
        }
    }
}

private val DATE_FORMATTER: DateTimeFormatter =
    DateTimeFormatter.ofPattern("MMM d, yyyy, HH:mm", Locale.getDefault()).withZone(ZoneId.systemDefault())

fun formatDate(iso: String?): String = parseInstantOrNull(iso)?.let { DATE_FORMATTER.format(it) } ?: "—"

fun formatDate(instant: Instant?): String = instant?.let { DATE_FORMATTER.format(it) } ?: "—"

fun formatRelativeTime(epochMs: Long, nowMs: Long = System.currentTimeMillis()): String {
    val diff = (nowMs - epochMs).coerceAtLeast(0L)
    val minutes = diff / 60_000L
    return when {
        minutes < 1 -> "Just now"
        minutes < 60 -> "$minutes min ago"
        minutes < 24 * 60 -> "${minutes / 60} h ago"
        minutes < 48 * 60 -> "Yesterday"
        else -> formatDate(Instant.ofEpochMilli(epochMs))
    }
}

// -----------------------------------------------------------------------------
// Activity indicator (top bar) and live progress bar
// -----------------------------------------------------------------------------

private fun activeCount(transfers: List<TransferEntity>): Int = transfers.count { it.isActive }

private fun attentionCount(transfers: List<TransferEntity>): Int = transfers.count { it.status == TransferStatus.FAILED }

/** Cloud icon with a badge: in-progress count (primary) or failed count (error). */
@Composable
fun ActivityIndicatorButton(transfers: List<TransferEntity>, onClick: () -> Unit) {
    val active = activeCount(transfers)
    val failed = attentionCount(transfers)
    val palette = LocalStatusPalette.current
    IconButton(onClick = onClick) {
        if (active > 0 || failed > 0) {
            BadgedBox(
                badge = {
                    if (active > 0) {
                        Badge(
                            containerColor = MaterialTheme.colorScheme.primary,
                            contentColor = MaterialTheme.colorScheme.onPrimary,
                        ) { Text(active.toString()) }
                    } else {
                        Badge(
                            containerColor = palette.failed,
                            contentColor = MaterialTheme.colorScheme.surface,
                        ) { Text(failed.toString()) }
                    }
                },
            ) {
                Icon(
                    imageVector = if (active > 0) Icons.Rounded.CloudUpload else Icons.Rounded.CloudOff,
                    contentDescription = when {
                        active > 0 -> "Activity: $active transfers in progress"
                        failed > 0 -> "Activity: $failed failed transfers"
                        else -> "Activity"
                    },
                    tint = when {
                        active > 0 -> MaterialTheme.colorScheme.primary
                        failed > 0 -> palette.failed
                        else -> LocalContentColor.current
                    },
                )
            }
        } else {
            Icon(
                imageVector = Icons.Rounded.CloudQueue,
                contentDescription = "Activity",
            )
        }
    }
}

/** Live upload/download strip shown under the Files top bar while work is running. */
@Composable
fun ActiveTransfersBar(transfers: List<TransferEntity>, onView: () -> Unit) {
    val active = transfers.filter { it.isActive }
    if (active.isEmpty()) return
    val current = active.firstOrNull {
        it.status == TransferStatus.UPLOADING || it.status == TransferStatus.DOWNLOADING
    } ?: active.first()
    val inProgress = current.status == TransferStatus.UPLOADING || current.status == TransferStatus.DOWNLOADING
    val progress = (current.progress.coerceIn(0, 100)) / 100f
    Surface(
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Column(Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (inProgress) {
                    CircularProgressIndicator(
                        progress = { progress },
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.primary,
                    )
                } else {
                    CircularProgressIndicator(
                        modifier = Modifier.size(18.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        text = current.name,
                        style = MaterialTheme.typography.bodySmall,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    val verb = when {
                        current.direction == TransferDirection.DOWNLOAD -> "Downloading"
                        current.status == TransferStatus.PENDING -> "Waiting to upload"
                        else -> "Uploading"
                    }
                    Text(
                        text = if (active.size > 1) "$verb · ${active.size} in progress" else "$verb ${current.progress}%",
                        style = MaterialTheme.typography.labelSmall,
                        maxLines = 1,
                    )
                }
                TextButton(onClick = onView) {
                    Text("View", color = MaterialTheme.colorScheme.onPrimaryContainer)
                }
            }
            LinearProgressIndicator(
                progress = { if (inProgress) progress else 0f },
                modifier = Modifier.fillMaxWidth().height(2.dp),
                color = MaterialTheme.colorScheme.primary,
                trackColor = MaterialTheme.colorScheme.primary.copy(alpha = 0.15f),
            )
        }
    }
}

/** Small spinning indicator used inside buttons. */
@Composable
fun ButtonSpinner(modifier: Modifier = Modifier, color: Color = LocalContentColor.current) {
    CircularProgressIndicator(
        modifier = modifier.size(18.dp),
        strokeWidth = 2.dp,
        color = color,
    )
}

/** Icon used for auto-sync status rows. */
@Composable
fun AutoSyncStatusIcon() {
    Icon(Icons.Rounded.Sync, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
}
