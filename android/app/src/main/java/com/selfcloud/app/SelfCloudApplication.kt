package com.selfcloud.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory

class SelfCloudApplication : Application(), ImageLoaderFactory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        container.autoSyncManager.ensureScheduled()
    }

    /**
     * Coil shares the app's OkHttp client, so authenticated thumbnail and
     * preview requests automatically carry the bearer token. Cache headers are
     * ignored because image URLs include the item version and are immutable.
     */
    override fun newImageLoader(): ImageLoader =
        ImageLoader.Builder(this)
            .okHttpClient(container.okHttpClient)
            .crossfade(true)
            .respectCacheHeaders(false)
            .build()
}
