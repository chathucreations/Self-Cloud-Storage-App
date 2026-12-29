package com.selfcloud.app.data.remote

/** DTOs mirroring the SelfCloud JSON API (camelCase field names match the server). */
data class ApiItem(
    val id: String,
    val type: String,
    val name: String,
    val parentId: String? = null,
    val size: Long = 0L,
    val mimeType: String? = null,
    val hash: String? = null,
    val version: Int = 1,
    val syncStatus: String? = "synced",
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val modifiedAt: String? = null,
    val changeSeq: Long = 0L,
    /** True when a public share link is active for this file. */
    val isPublic: Boolean = false,
) {
    val isFolder: Boolean get() = type == "folder"
}

/** Public-share state of a file (GET/POST/DELETE /api/files/:id/share). */
data class ShareStateResponse(
    val fileId: String = "",
    val shared: Boolean = false,
    val shareUrl: String? = null,
    val sharedAt: String? = null,
)

data class LoginRequest(val username: String, val password: String)

data class UserDto(
    val id: Long,
    val username: String,
    val createdAt: String? = null,
    /** Digits-only international phone number (e.g. "94703268696"), or null when unset. */
    val phone: String? = null,
    val role: String? = null,
)

data class LoginResponse(
    val token: String,
    val tokenType: String = "Bearer",
    val expiresAt: String? = null,
    val user: UserDto,
)

/** POST /api/auth/otp/request — answers the same whether or not the number has an account. */
data class OtpRequestBody(val phone: String)

data class OtpRequestResponse(
    val ok: Boolean = true,
    val expiresInSeconds: Int = 600,
    val resendAfterSeconds: Int = 60,
)

/** POST /api/auth/otp/verify — returns the same session payload as password login. */
data class OtpVerifyBody(val phone: String, val code: String)

/**
 * PATCH /api/auth/me. An empty `phone` string clears the number (Gson omits
 * nulls, so clearing must be sent as "").
 */
data class UpdateProfileRequest(val username: String? = null, val phone: String? = null)

data class SessionDto(val expiresAt: String? = null)

data class MeResponse(val user: UserDto, val session: SessionDto? = null)

data class FileListResponse(
    val folder: ApiItem? = null,
    val breadcrumb: List<ApiItem> = emptyList(),
    val items: List<ApiItem> = emptyList(),
    val total: Int = 0,
)

data class CreateFolderRequest(val name: String, val parentId: String? = null)

data class UpdateItemRequest(val name: String? = null, val parentId: String? = null, val expectedVersion: Int? = null)

data class MoveRequest(val parentId: String, val expectedVersion: Int? = null)

data class DeleteResponse(val deleted: Boolean = true, val id: String = "", val deletedIds: List<String> = emptyList())

// ---- Sync ----

data class LocalSyncItem(
    val path: String,
    val type: String,
    val hash: String? = null,
    val size: Long? = null,
    val modifiedAt: String? = null,
)

data class CompareRequest(
    val folderId: String = "root",
    val mode: String = "backup",
    val localItems: List<LocalSyncItem> = emptyList(),
)

data class RemoteFolderRef(val id: String, val path: String)
data class FolderToCreate(val path: String)

data class UploadPlan(
    val path: String,
    val parentPath: String = "",
    val name: String = "",
    val existingId: String? = null,
    val overwrite: Boolean = false,
    val reason: String = "new",
    val size: Long? = null,
    val hash: String? = null,
    val modifiedAt: String? = null,
)

data class DownloadPlan(
    val path: String,
    val reason: String? = null,
    val item: ApiItem? = null,
)

data class RemoteOnlyEntry(val path: String, val item: ApiItem? = null)

data class SyncConflict(
    val path: String? = null,
    val reason: String? = null,
    val message: String? = null,
    val remoteId: String? = null,
)

data class CompareSummary(
    val localItems: Int = 0,
    val remoteItems: Int = 0,
    val toCreateFolders: Int = 0,
    val toUpload: Int = 0,
    val toDownload: Int = 0,
    val remoteOnly: Int = 0,
    val conflicts: Int = 0,
    val unchanged: Int = 0,
)

data class CompareResponse(
    val mode: String = "backup",
    val scopeFolder: ApiItem? = null,
    val folders: List<RemoteFolderRef> = emptyList(),
    val toCreateFolders: List<FolderToCreate> = emptyList(),
    val toUpload: List<UploadPlan> = emptyList(),
    val toDownload: List<DownloadPlan> = emptyList(),
    val remoteOnly: List<RemoteOnlyEntry> = emptyList(),
    val conflicts: List<SyncConflict> = emptyList(),
    val unchanged: Int = 0,
    val cursor: Long = 0L,
    val summary: CompareSummary? = null,
)

data class ChangeUpsert(
    val seq: Long = 0L,
    val action: String = "upsert",
    val item: ApiItem? = null,
)

data class ChangesResponse(
    val cursor: Long = 0L,
    val nextCursor: Long = 0L,
    val latestCursor: Long = 0L,
    val hasMore: Boolean = false,
    val changes: List<ChangeUpsert> = emptyList(),
)

// ---- Errors ----

data class ApiErrorBody(val code: String? = null, val message: String? = null, val details: Any? = null)
data class ErrorEnvelope(val error: ApiErrorBody? = null)
