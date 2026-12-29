package com.selfcloud.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.selfcloud.app.ui.AppViewModel
import com.selfcloud.app.ui.AppViewModelFactory
import com.selfcloud.app.ui.FilesViewModel
import com.selfcloud.app.ui.LoginScreen
import com.selfcloud.app.ui.MainScreen
import com.selfcloud.app.ui.theme.SelfCloudTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as SelfCloudApplication).container

        setContent {
            SelfCloudTheme {
                val factory = remember(container) { AppViewModelFactory(container) }
                val appViewModel: AppViewModel = viewModel(factory = factory)
                val appState by appViewModel.uiState.collectAsStateWithLifecycle()

                if (appState.loggedIn) {
                    // A new sessionId per login gives the browser fresh per-session state.
                    val filesViewModel: FilesViewModel = viewModel(
                        key = "files-${appState.sessionId}",
                        factory = factory,
                    )
                    MainScreen(
                        container = container,
                        appViewModel = appViewModel,
                        filesViewModel = filesViewModel,
                    )
                } else {
                    LoginScreen(
                        initialServerUrl = appState.serverUrl,
                        initialUsername = appState.username,
                        notice = appState.loginMessage,
                        onLogin = appViewModel::login,
                        onRequestOtp = appViewModel::requestOtp,
                        onVerifyOtp = appViewModel::loginWithOtp,
                    )
                }
            }
        }
    }
}
