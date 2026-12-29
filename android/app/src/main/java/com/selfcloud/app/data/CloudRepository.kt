package com.selfcloud.app.data

import android.content.ContentResolver
import android.net.Uri
import com.selfcloud.app.data.remote.ApiException
import com.selfcloud.app.data.remote.ApiItem
import com.selfcloud.app.data.remote.ChangesResponse
import com.selfcloud.app.data.remote.CloudApi
import com.selfcloud.app.data.remote.CompareRequest
import com.selfcloud.app.data.remote.CompareResponse
import com.selfcloud.app.data.remote.ContentUriRequestBody
import com.selfcloud.app.data.remote.CreateFolderRequest
import com.selfcloud.app.data.remote.DeleteResponse
import com.selfcloud.app.data.remote.FileListResponse
import com.selfcloud.app.data.remote.LocalSyncItem
import com.selfcloud.app.data.remote.LoginRequest
import com.selfcloud.app.data.remote.MoveRequest
import com.selfcloud.app.data.remote.OtpRequestBody
import com.selfcloud.app.data.remote.OtpRequestResponse
import com.selfcloud.app.data.remote.OtpVerifyBody
import com.selfcloud.app.data.remote.ShareStateResponse
import com.selfcloud.app.data.remote.UpdateItemRequest
import com.selfcloud.app.data.remote.UpdateProfileRequest
import com.selfcloud.app.data.remote.UserDto
import com.selfcloud.app.data.remote.normalizeServerUrl
import com.selfcloud.app.data.remote.parseApiException
import com.selfcloud.app.data.remote.toApiException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import retrofit2.HttpException
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import kotlin.coroutines.coroutineContext

/**
 * Single gateway to the SelfCloud REST API. Holds no UI state and is safe to
 * share between the UI, transfer manager and WorkManager worker.
 */
class CloudRepository(
    private val api: CloudApi,
    private val secureStore: SecureStore,
    private val contentResolver: ContentResolver,
) {
    // ---- Auth / session -----------------------------------------------------

    suspend fun login(rawBaseUrl: String, username: String, password: String): UserDto {
        val base = normalizeServerUrl(rawBaseUrl)
        if (username.isBlank()) throw ApiException("invalid_username", "Enter your username.")
        if (password.isEmpty()) throw ApiException("invalid_password", "Enter your password.")
        val response = call { api.login("$base/api/auth/login", LoginRequest(username.trim(), password)) }
        secureStore.saveSession(
            baseUrl = base,
            username = response.user.username,
            token = response.token,
            userId = response.user.id,
            expiresAt = response.expiresAt,
            phone = response.user.phone,
        )
        return response.user
    }

    /**
     * Asks the server to text a login code to the phone number linked to an
     * account. The response is intentionally generic (it is the same for
     * unknown numbers), so it never reveals whether the number is registered.
     */
    suspend fun requestOtp(rawBaseUrl: String, phone: String): OtpRequestResponse {
        val base = normalizeServerUrl(rawBaseUrl)
        val trimmedPhone = phone.trim()
        if (trimmedPhone.isEmpty()) throw ApiException("invalid_phone", "Enter your phone number.")
        return call { api.requestOtp("$base/api/auth/otp/request", OtpRequestBody(trimmedPhone)) }
    }

    /** Verifies an SMS code and stores the resulting bearer session, like [login]. */
    suspend fun verifyOtp(rawBaseUrl: String, phone: String, code: String): UserDto {
        val base = normalizeServerUrl(rawBaseUrl)
        val trimmedPhone = phone.trim()
        val trimmedCode = code.trim()
        if (trimmedPhone.isEmpty()) throw ApiException("invalid_phone", "Enter your phone number.")
        if (trimmedCode.isEmpty()) throw ApiException("invalid_otp", "Enter the code from the SMS.")
        val response = call {
            api.verifyOtp("$base/api/auth/otp/verify", OtpVerifyBody(trimmedPhone, trimmedCode))
        }
        secureStore.saveSession(
            baseUrl = base,
            username = response.user.username,
            token = response.token,
            userId = response.user.id,
            expiresAt = response.expiresAt,
            phone = response.user.phone,
        )
        return response.user
    }

    /** Edits the signed-in user's profile. A null/blank [phone] removes the number. */
    suspend fun updateProfile(username: String, phone: String?): UserDto {
        val cleanUsername = username.trim()
        if (cleanUsername.isEmpty()) throw ApiException("invalid_username", "Enter a username.")
        val response = call {
            api.updateProfile(
                endpoint("api", "auth", "me"),
                // Gson omits null fields, so clearing the phone is sent as "".
                UpdateProfileRequest(username = cleanUsername, phone = phone?.trim().orEmpty()),
            )
        }
        secureStore.saveProfile(response.user.username, response.user.phone)
        return response.user
    }

    suspend fun refreshSession(): UserDto {
        val user = call { api.me(endpoint("api", "auth", "me")) }.user
        secureStore.saveProfile(user.username, user.phone)
        return user
    }

    /**
     * Clears the local session immediately (so logout works offline and the UI
     * never waits on the network), then best-effort revokes the token server-side.
     */
    suspend fun logout() {
        val token = secureStore.token
        val logoutUrl = if (!token.isNullOrBlank() && !secureStore.baseUrl.isNullOrBlank()) {
            runCatching { endpoint("api", "auth", "logout") }.getOrNull()
        } else {
            null
        }
        secureStore.clearSession()
        if (token != null && logoutUrl != null) {
            try {
                api.logout(logoutUrl, "Bearer $token")
            } catch (_: Exception) {
                // The token will expire on its own; the device has already forgotten it.
            }
        }
    }

    // ---- Files and folders --------------------------------------------------

    suspend fun listFiles(
        folderId: String? = null,
        search: String? = null,
        sort: String = "name",
        order: String = "asc",
        type: String = "all",
        limit: Int = 500,
    ): FileListResponse {
        val query = mutableListOf<Pair<String, String?>>()
        if (!search.isNullOrBlank()) query += "search" to search.trim()
        else query += "folderId" to (folderId ?: "root")
        query += "sort" to sort
        query += "order" to order
        query += "type" to type
        query += "limit" to limit.toString()
        return call { api.listFiles(endpoint("api", "files", query = query)) }
    }

    suspend fun getItem(id: String): ApiItem = call { api.getItem(endpoint("api", "files", id)) }

    suspend fun createFolder(name: String, parentId: String?): ApiItem =
        call { api.createFolder(endpoint("api", "folders"), CreateFolderRequest(name, parentId)) }

    suspend fun renameItem(id: String, newName: String, expectedVersion: Int? = null): ApiItem =
        call {
            api.updateItem(
                endpoint("api", "files", id),
                UpdateItemRequest(name = newName, expectedVersion = expectedVersion),
            )
        }

    suspend fun moveItem(id: String, parentId: String, expectedVersion: Int? = null): ApiItem =
        call {
            api.moveItem(
                endpoint("api", "files", id, "move"),
                MoveRequest(parentId = parentId, expectedVersion = expectedVersion),
            )
        }

    suspend fun deleteItem(id: String, recursive: Boolean = false): DeleteResponse =
        call {
            api.deleteItem(
                endpoint(
                    "api", "files", id,
                    query = if (recursive) listOf("recursive" to "true") else emptyList(),
                ),
            )
        }

    // ---- Public share links (files only) ------------------------------------

    suspend fun getShareState(id: String): ShareStateResponse =
        call { api.getShareState(endpoint("api", "files", id, "share")) }

    /** Makes a file public. Idempotent: an existing link is kept. */
    suspend fun enableShare(id: String): ShareStateResponse =
        call { api.enableShare(endpoint("api", "files", id, "share")) }

    /** Revokes the public link. Idempotent: a private file stays private. */
    suspend fun disableShare(id: String): ShareStateResponse =
        call { api.disableShare(endpoint("api", "files", id, "share")) }

    // ---- Upload / download --------------------------------------------------

    suspend fun uploadUri(
        uri: Uri,
        filename: String,
        mimeType: String?,
        size: Long,
        folderId: String,
        overwrite: Boolean,
        clientModifiedAt: String?,
        onProgress: (bytesWritten: Long, totalBytes: Long) -> Unit,
    ): ApiItem {
        val body = ContentUriRequestBody(contentResolver, uri, mimeType, size, onProgress)
        val part = MultipartBody.Part.createFormData("file", filename, body)
        val plain = "text/plain".toMediaType()
        val folderPart = folderId.toRequestBody(plain)
        val overwritePart = (if (overwrite) "true" else "false").toRequestBody(plain)
        val modifiedPart = clientModifiedAt?.toRequestBody(plain)
        return call {
            api.uploadFile(endpoint("api", "files", "upload"), part, folderPart, overwritePart, modifiedPart)
        }
    }

    suspend fun downloadToUri(
        item: ApiItem,
        destination: Uri,
        onProgress: (bytesDone: Long, totalBytes: Long) -> Unit,
    ) = withContext(Dispatchers.IO) {
        openDownload(item).use { body ->
            val output = contentResolver.openOutputStream(destination, "w")
                ?: throw ApiException("destination_error", "Cannot write to the selected destination.")
            output.use { copyWithProgress(body.byteStream(), it, body.contentLength(), onProgress) }
        }
    }

    suspend fun downloadToFile(
        item: ApiItem,
        destination: File,
        onProgress: (bytesDone: Long, totalBytes: Long) -> Unit,
    ) = withContext(Dispatchers.IO) {
        destination.parentFile?.mkdirs()
        openDownload(item).use { body ->
            destination.outputStream().buffered().use { output ->
                copyWithProgress(body.byteStream(), output, body.contentLength(), onProgress)
            }
        }
    }

    private suspend fun openDownload(item: ApiItem) =
        call { api.downloadFile(endpoint("api", "files", item.id, "download")) }.let { response ->
            if (!response.isSuccessful) {
                val raw = try {
                    response.errorBody()?.string()
                } catch (_: Exception) {
                    null
                }
                throw parseApiException(response.code(), raw, response.message().ifBlank { "Download failed." })
            }
            response.body() ?: throw ApiException("empty_response", "The server returned an empty file.")
        }

    private suspend fun copyWithProgress(
        input: InputStream,
        output: OutputStream,
        totalHint: Long,
        onProgress: (Long, Long) -> Unit,
    ) {
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        var lastReport = 0L
        while (true) {
            coroutineContext.ensureActive()
            val read = input.read(buffer)
            if (read == -1) break
            output.write(buffer, 0, read)
            total += read
            val now = System.currentTimeMillis()
            if (now - lastReport >= 90L) {
                lastReport = now
                onProgress(total, if (totalHint > 0) totalHint else total)
            }
        }
        output.flush()
        onProgress(total, if (totalHint > 0) totalHint else total)
    }

    /**
     * Absolute URL for Coil to fetch an authenticated inline preview/thumbnail.
     * The version parameter is ignored by the server and only busts Coil's
     * memory/disk cache when a file is overwritten.
     */
    fun inlineContentUrl(itemId: String, version: Int? = null): String = endpoint(
        "api", "files", itemId, "download",
        query = buildList {
            add("inline" to "1")
            if (version != null) add("v" to version.toString())
        },
    )

    // ---- Sync ---------------------------------------------------------------

    suspend fun compare(folderId: String, localItems: List<LocalSyncItem>, mode: String = "backup"): CompareResponse =
        call { api.compare(endpoint("api", "sync", "compare"), CompareRequest(folderId, mode, localItems)) }

    suspend fun changes(cursor: Long, limit: Int = 200): ChangesResponse =
        call {
            api.changes(
                endpoint(
                    "api", "sync", "changes",
                    query = listOf("cursor" to cursor.toString(), "limit" to limit.toString()),
                ),
            )
        }

    // ---- URL + error helpers ------------------------------------------------

    private fun endpoint(
        vararg segments: String,
        query: List<Pair<String, String?>> = emptyList(),
    ): String {
        val base = secureStore.baseUrl?.toHttpUrl()
            ?: throw ApiException("not_configured", "Server address is missing. Sign in again.")
        val builder = base.newBuilder()
        segments.forEach { builder.addPathSegment(it) }
        query.forEach { (key, value) -> if (value != null) builder.addQueryParameter(key, value) }
        return builder.build().toString()
    }

    private suspend fun <T> call(block: suspend () -> T): T =
        try {
            block()
        } catch (e: HttpException) {
            throw e.toApiException()
        }
}
