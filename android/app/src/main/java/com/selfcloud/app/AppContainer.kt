package com.selfcloud.app

import android.content.Context
import com.google.gson.GsonBuilder
import com.selfcloud.app.data.AutoSyncEngine
import com.selfcloud.app.data.AutoSyncManager
import com.selfcloud.app.data.CloudRepository
import com.selfcloud.app.data.SecureStore
import com.selfcloud.app.data.TransferManager
import com.selfcloud.app.data.local.AppDatabase
import com.selfcloud.app.data.remote.AuthInterceptor
import com.selfcloud.app.data.remote.CloudApi
import kotlinx.coroutines.flow.MutableSharedFlow
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit

/**
 * Manual dependency graph shared by the whole application (Activity, ViewModels
 * and WorkManager workers). Keeping it explicit avoids reflection-based DI.
 */
class AppContainer(context: Context) {
    val appContext: Context = context.applicationContext

    val secureStore = SecureStore(appContext)
    val database = AppDatabase.getInstance(appContext)
    val transferDao = database.transferDao()

    /** Emits when any authenticated request gets HTTP 401. */
    val sessionExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 4)

    val okHttpClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(AuthInterceptor(tokenProvider = { secureStore.token }, sessionEvents = sessionExpired))
        .apply {
            if (BuildConfig.DEBUG) {
                addInterceptor(HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC })
            }
        }
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(120, TimeUnit.SECONDS)
        .build()

    private val api: CloudApi = Retrofit.Builder()
        // Every endpoint uses an absolute @Url, so this is only a required placeholder.
        .baseUrl("http://localhost/")
        .client(okHttpClient)
        .addConverterFactory(GsonConverterFactory.create(GsonBuilder().create()))
        .build()
        .create(CloudApi::class.java)

    val repository = CloudRepository(api, secureStore, appContext.contentResolver)
    val transferManager = TransferManager(appContext, repository, transferDao)
    val autoSyncManager = AutoSyncManager(appContext)
    val autoSyncEngine = AutoSyncEngine(appContext, repository, transferManager)
}
