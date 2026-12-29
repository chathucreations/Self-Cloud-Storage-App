package com.selfcloud.app.data.remote

import com.google.gson.Gson
import okhttp3.HttpUrl.Companion.toHttpUrl
import retrofit2.HttpException
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException

/** User-presentable API failure with the server's stable error code. */
class ApiException(
    val code: String,
    override val message: String,
    val httpStatus: Int = 0,
) : IOException(message)

private val gson = Gson()

fun parseApiException(httpStatus: Int, errorBody: String?, fallbackMessage: String): ApiException {
    return try {
        val envelope = errorBody?.let { gson.fromJson(it, ErrorEnvelope::class.java) }
        val code = envelope?.error?.code ?: "http_$httpStatus"
        val message = envelope?.error?.message?.takeIf { it.isNotBlank() } ?: fallbackMessage
        ApiException(code, message, httpStatus)
    } catch (_: Exception) {
        ApiException("http_$httpStatus", fallbackMessage, httpStatus)
    }
}

fun HttpException.toApiException(): ApiException {
    val response = response()
    val raw = try {
        response?.errorBody()?.string()
    } catch (_: Exception) {
        null
    }
    return parseApiException(response?.code() ?: 0, raw, message() ?: "Request failed.")
}

fun Throwable.toUserMessage(): String = when (this) {
    is ApiException -> message
    is UnknownHostException, is ConnectException -> "Cannot reach the server. Check the address and your connection."
    is SocketTimeoutException -> "The server took too long to respond. Try again."
    is IOException -> message?.takeIf { it.isNotBlank() } ?: "Network error. Check your connection and try again."
    else -> message?.takeIf { it.isNotBlank() } ?: "Something went wrong."
}

/** Normalize a user-entered server address into a base URL without a trailing slash. */
fun normalizeServerUrl(raw: String): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) throw ApiException("invalid_server_url", "Enter your server URL.")
    val candidate = if (trimmed.startsWith("http://", ignoreCase = true) || trimmed.startsWith("https://", ignoreCase = true)) {
        trimmed
    } else {
        "http://$trimmed"
    }
    val parsed = try {
        candidate.toHttpUrl()
    } catch (_: IllegalArgumentException) {
        throw ApiException("invalid_server_url", "Enter a valid URL, for example https://cloud.example.com")
    }
    if (parsed.scheme != "http" && parsed.scheme != "https") {
        throw ApiException("invalid_server_url", "Server URL must start with http:// or https://")
    }
    if (parsed.query != null || parsed.fragment != null) {
        throw ApiException("invalid_server_url", "Server URL cannot contain a query string or fragment.")
    }
    return parsed.toString().trimEnd('/')
}
