package com.selfcloud.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudDownload
import androidx.compose.material.icons.rounded.CloudQueue
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.selfcloud.app.data.local.TransferDirection
import com.selfcloud.app.data.local.TransferEntity
import com.selfcloud.app.data.local.TransferStatus
import com.selfcloud.app.ui.components.formatBytes
import com.selfcloud.app.ui.components.formatRelativeTime
import com.selfcloud.app.ui.theme.LocalStatusPalette

/**
 * Dedicated Sync / Activity sheet: live progress for every upload and download,
 * recent history, retry for failed uploads and dismiss/clear for finished rows.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ActivitySheet(
    transfers: List<TransferEntity>,
    onDismiss: () -> Unit,
    onRetry: (String) -> Unit,
    onDismissTransfer: (String) -> Unit,
    onClearFinished: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 20.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Activity",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = summaryText(transfers),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (transfers.any { it.isFinished }) {
                    TextButton(onClick = onClearFinished) { Text("Clear finished") }
                }
            }
            Spacer(Modifier.height(10.dp))

            if (transfers.isEmpty()) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 34.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.CloudQueue,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(42.dp),
                    )
                    Spacer(Modifier.height(10.dp))
                    Text("No transfers yet", style = MaterialTheme.typography.titleMedium)
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "Uploads and downloads you start appear here with live progress.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 24.dp),
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 500.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    items(transfers, key = { it.id }) { transfer ->
                        ActivityRow(transfer = transfer, onRetry = onRetry, onDismiss = onDismissTransfer)
                    }
                }
            }
        }
    }
}

private fun summaryText(transfers: List<TransferEntity>): String {
    val active = transfers.count { it.isActive }
    val done = transfers.count { it.status == TransferStatus.SYNCED }
    val failed = transfers.count { it.status == TransferStatus.FAILED }
    val parts = buildList {
        if (active > 0) add("$active in progress")
        if (done > 0) add("$done done")
        if (failed > 0) add("$failed failed")
    }
    return parts.joinToString(" · ").ifEmpty { "No recent transfers" }
}

@Composable
private fun ActivityRow(
    transfer: TransferEntity,
    onRetry: (String) -> Unit,
    onDismiss: (String) -> Unit,
) {
    val palette = LocalStatusPalette.current
    val isUpload = transfer.direction == TransferDirection.UPLOAD
    val failed = transfer.status == TransferStatus.FAILED
    val statusText: String
    val statusColor = when (transfer.status) {
        TransferStatus.PENDING -> { statusText = "Waiting"; palette.pending }
        TransferStatus.UPLOADING -> { statusText = "Uploading ${transfer.progress}%"; palette.uploading }
        TransferStatus.DOWNLOADING -> { statusText = "Downloading ${transfer.progress}%"; palette.uploading }
        TransferStatus.SYNCED -> { statusText = "Synced"; palette.synced }
        else -> { statusText = "Failed"; palette.failed }
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerLow)
            .padding(start = 10.dp, top = 10.dp, bottom = 10.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(if (failed) palette.failedContainer else MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = if (isUpload) Icons.Rounded.CloudUpload else Icons.Rounded.CloudDownload,
                contentDescription = if (isUpload) "Upload" else "Download",
                tint = if (failed) palette.failed else MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(22.dp),
            )
        }
        Spacer(Modifier.width(10.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = transfer.name,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = statusText,
                    style = MaterialTheme.typography.labelSmall,
                    color = statusColor,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            Spacer(Modifier.height(4.dp))
            when (transfer.status) {
                TransferStatus.UPLOADING, TransferStatus.DOWNLOADING -> {
                    LinearProgressIndicator(
                        progress = { transfer.progress.coerceIn(0, 100) / 100f },
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = palette.uploading,
                        trackColor = palette.uploadingContainer,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "${formatBytes(transfer.bytesDone)} / ${formatBytes(transfer.bytesTotal)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                TransferStatus.PENDING -> {
                    LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = palette.pending,
                        trackColor = palette.pendingContainer,
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = "${formatBytes(transfer.bytesTotal)} · queued",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                TransferStatus.FAILED -> {
                    Text(
                        text = transfer.error ?: "Something went wrong.",
                        style = MaterialTheme.typography.labelSmall,
                        color = palette.failed,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                else -> {
                    val detail = "${if (isUpload) "Uploaded" else "Saved"} · " +
                        "${formatBytes(transfer.bytesTotal)} · ${formatRelativeTime(transfer.updatedAt)}"
                    Text(
                        text = detail,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
        if (transfer.status == TransferStatus.FAILED) {
            if (isUpload && !transfer.localUri.isNullOrBlank()) {
                IconButton(onClick = { onRetry(transfer.id) }) {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "Retry ${transfer.name}",
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            IconButton(onClick = { onDismiss(transfer.id) }) {
                Icon(imageVector = Icons.Rounded.Close, contentDescription = "Dismiss ${transfer.name}")
            }
        } else if (transfer.isFinished) {
            IconButton(onClick = { onDismiss(transfer.id) }) {
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = "Dismiss ${transfer.name}",
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else {
            Spacer(Modifier.width(8.dp))
        }
    }
}
