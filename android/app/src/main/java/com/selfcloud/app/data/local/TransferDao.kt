package com.selfcloud.app.data.local

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow

@Dao
interface TransferDao {
    @Query("SELECT * FROM transfers ORDER BY createdAt DESC")
    fun observeAll(): Flow<List<TransferEntity>>

    @Query("SELECT * FROM transfers WHERE id = :id LIMIT 1")
    suspend fun findById(id: String): TransferEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: TransferEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(entities: List<TransferEntity>)

    @Query(
        """UPDATE transfers
              SET status = :status, progress = :progress, bytesDone = :bytesDone,
                  bytesTotal = CASE WHEN :bytesTotal > 0 THEN :bytesTotal ELSE bytesTotal END,
                  mimeType = COALESCE(:mimeType, mimeType),
                  error = :error, updatedAt = :updatedAt
            WHERE id = :id"""
    )
    suspend fun updateProgress(
        id: String,
        status: String,
        progress: Int,
        bytesDone: Long,
        bytesTotal: Long,
        mimeType: String?,
        error: String?,
        updatedAt: Long = System.currentTimeMillis(),
    )

    @Query("UPDATE transfers SET status = 'FAILED', error = :message, updatedAt = :now WHERE status IN ('PENDING','UPLOADING','DOWNLOADING')")
    suspend fun failInterrupted(message: String, now: Long = System.currentTimeMillis())

    @Query("DELETE FROM transfers WHERE id = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM transfers WHERE status IN ('SYNCED','FAILED')")
    suspend fun clearFinished()

    @Query("DELETE FROM transfers WHERE status = 'SYNCED' AND updatedAt < :cutoff")
    suspend fun pruneOldSynced(cutoff: Long)

    @Query("DELETE FROM transfers WHERE direction = 'UPLOAD' AND source = 'AUTO_SYNC' AND status = 'FAILED' AND folderId = :folderId AND name = :name")
    suspend fun deleteFailedAutoSyncPlaceholder(folderId: String, name: String)

    @Query("DELETE FROM transfers")
    suspend fun deleteAll()
}
