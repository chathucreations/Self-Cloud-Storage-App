package com.selfcloud.app.data.remote

import android.content.ContentResolver
import android.net.Uri
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody
import okio.BufferedSink
import java.io.IOException

/**
 * Streams a content:// URI straight into OkHttp while reporting upload progress.
 * Nothing is copied into a large in-memory buffer.
 */
class ContentUriRequestBody(
    private val contentResolver: ContentResolver,
    private val uri: Uri,
    private val mimeType: String?,
    private val declaredSize: Long,
    private val onProgress: (bytesWritten: Long, totalBytes: Long) -> Unit,
) : RequestBody() {

    override fun contentType(): MediaType? =
        (mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream").toMediaTypeOrNull()

    override fun contentLength(): Long = declaredSize

    override fun writeTo(sink: BufferedSink) {
        val input = contentResolver.openInputStream(uri)
            ?: throw IOException("The selected file can no longer be read.")
        input.use { stream ->
            val buffer = ByteArray(DEFAULT_BUFFER_SIZE)
            var written = 0L
            while (true) {
                val read = stream.read(buffer)
                if (read == -1) break
                sink.write(buffer, 0, read)
                written += read
                onProgress(written, declaredSize)
            }
        }
    }
}
