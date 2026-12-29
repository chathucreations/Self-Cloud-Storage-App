package com.selfcloud.app.data.remote

import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Part
import retrofit2.http.Streaming
import retrofit2.http.Url

/**
 * Absolute-URL Retrofit interface. Using @Url on every call lets the user edit
 * the server address without rebuilding the HTTP client.
 */
interface CloudApi {
    @POST
    suspend fun login(@Url url: String, @Body body: LoginRequest): LoginResponse

    @POST
    suspend fun requestOtp(@Url url: String, @Body body: OtpRequestBody): OtpRequestResponse

    @POST
    suspend fun verifyOtp(@Url url: String, @Body body: OtpVerifyBody): LoginResponse

    @PATCH
    suspend fun updateProfile(@Url url: String, @Body body: UpdateProfileRequest): MeResponse

    @GET
    suspend fun me(@Url url: String): MeResponse

    /**
     * Logout passes the bearer token explicitly because the local session is
     * wiped before the network call so signing out is instant and offline-safe.
     */
    @POST
    suspend fun logout(
        @Url url: String,
        @Header("Authorization") authorization: String,
    ): Response<Unit>

    @GET
    suspend fun listFiles(@Url url: String): FileListResponse

    @POST
    suspend fun createFolder(@Url url: String, @Body body: CreateFolderRequest): ApiItem

    @GET
    suspend fun getItem(@Url url: String): ApiItem

    @PATCH
    suspend fun updateItem(@Url url: String, @Body body: UpdateItemRequest): ApiItem

    @POST
    suspend fun moveItem(@Url url: String, @Body body: MoveRequest): ApiItem

    @DELETE
    suspend fun deleteItem(@Url url: String): DeleteResponse

    @GET
    suspend fun getShareState(@Url url: String): ShareStateResponse

    @POST
    suspend fun enableShare(@Url url: String): ShareStateResponse

    @DELETE
    suspend fun disableShare(@Url url: String): ShareStateResponse

    @Multipart
    @POST
    suspend fun uploadFile(
        @Url url: String,
        @Part file: MultipartBody.Part,
        @Part("folderId") folderId: RequestBody,
        @Part("overwrite") overwrite: RequestBody?,
        @Part("clientModifiedAt") clientModifiedAt: RequestBody?,
    ): ApiItem

    @Streaming
    @GET
    suspend fun downloadFile(@Url url: String): Response<ResponseBody>

    @POST
    suspend fun compare(@Url url: String, @Body body: CompareRequest): CompareResponse

    @GET
    suspend fun changes(@Url url: String): ChangesResponse
}
