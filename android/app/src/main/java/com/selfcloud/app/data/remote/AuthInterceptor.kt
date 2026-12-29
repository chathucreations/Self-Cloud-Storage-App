package com.selfcloud.app.data.remote

import kotlinx.coroutines.flow.MutableSharedFlow
import okhttp3.Interceptor
import okhttp3.Response
import java.net.HttpURLConnection

/**
 * Adds the bearer token to every request except the public sign-in endpoints
 * (password login and OTP request/verify) and emits a session-expired event
 * when an authenticated request receives HTTP 401.
 */
class AuthInterceptor(
    private val tokenProvider: () -> String?,
    private val sessionEvents: MutableSharedFlow<Unit>,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val path = original.url.encodedPath
        val builder = original.newBuilder()
        val token = tokenProvider()
        val isPublic = PUBLIC_PATHS.any { path.endsWith(it) }
        val hadAuth = !token.isNullOrBlank() && !isPublic
        if (hadAuth) {
            builder.header("Authorization", "Bearer $token")
        }
        val response = chain.proceed(builder.build())
        if (response.code == HttpURLConnection.HTTP_UNAUTHORIZED && hadAuth && !path.endsWith("/api/auth/logout")) {
            sessionEvents.tryEmit(Unit)
        }
        return response
    }

    private companion object {
        val PUBLIC_PATHS = listOf(
            "/api/auth/login",
            "/api/auth/otp/request",
            "/api/auth/otp/verify",
        )
    }
}
