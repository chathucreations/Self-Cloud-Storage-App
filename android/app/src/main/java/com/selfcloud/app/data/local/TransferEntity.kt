package com.selfcloud.app.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey

object TransferStatus {
    const val PENDING = "PENDING"
    const val UPLOADING = "UPLOADING"
    const val DOWNLOADING = "DOWNLOADING"
    const val SYNCED = "SYNCED"
    const val FAILED = "FAILED"
}

object TransferDirection {
    const val UPLOAD = "UPLOAD"
    const val DOWNLOAD = "DOWNLOAD"
}

object TransferSource {
    const val MANUAL = "MANUAL"
    const val AUTO_SYNC = "AUTO_SYNC"
    const val PREVIEW = "PREVIEW"
}

/**
 * One row per upload/download shown in the Activity sheet. Pending, uploading
 * and failed uploads are also merged into the file browser as placeholder rows.
 */
@Entity(tableName = "transfers")
data class TransferEntity(
    @PrimaryKey val id: String,
    val name: String,
    val direction: String,
    val status: String,
    val progress: Int = 0,
    val bytesTotal: Long = 0L,
    val bytesDone: Long = 0L,
    val error: String? = null,
    val folderId: String? = null,
    val mimeType: String? = null,
    val localUri: String? = null,
    val itemId: String? = null,
    val source: String = TransferSource.MANUAL,
    val overwrite: Boolean = false,
    val clientModifiedAt: String? = null,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
) {
    val isActive: Boolean
        get() = status == TransferStatus.PENDING || status == TransferStatus.UPLOADING || status == TransferStatus.DOWNLOADING

    val isFinished: Boolean
        get() = status == TransferStatus.SYNCED || status == TransferStatus.FAILED
}
