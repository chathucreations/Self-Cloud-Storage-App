package com.selfcloud.app.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.selfcloud.app.AppContainer
import com.selfcloud.app.data.remote.OtpRequestResponse
import com.selfcloud.app.data.remote.UserDto
import com.selfcloud.app.data.remote.toUserMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AppUiState(
    val loggedIn: Boolean = false,
    val username: String? = null,
    /** Digits-only international phone number linked for SMS sign-in, or null. */
    val phone: String? = null,
    val serverUrl: String? = null,
    /** Shown as a notice on the login screen, e.g. after the session expires. */
    val loginMessage: String? = null,
    /** Incremented on every login so per-session ViewModels are recreated. */
    val sessionId: Int = 0,
)

/**
 * Owns the signed-in/out boundary. Login, logout and session expiry all funnel
 * through here so background work, transfers and the secure store stay in sync.
 */
class AppViewModel(private val container: AppContainer) : ViewModel() {
    private val _uiState = MutableStateFlow(
        AppUiState(
            loggedIn = container.secureStore.isLoggedIn,
            username = container.secureStore.username,
            phone = container.secureStore.phone,
            serverUrl = container.secureStore.baseUrl,
            sessionId = if (container.secureStore.isLoggedIn) 1 else 0,
        ),
    )
    val uiState: StateFlow<AppUiState> = _uiState.asStateFlow()

    init {
        viewModelScope.launch {
            container.sessionExpired.collect {
                if (_uiState.value.loggedIn) {
                    signOut("Your session expired. Please sign in again.")
                }
            }
        }
    }

    /** Attempts to sign in with a password. [onDone] receives null on success or a readable error. */
    fun login(rawServerUrl: String, username: String, password: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                val user = container.repository.login(rawServerUrl, username, password)
                finishLogin(user)
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    /**
     * Requests an SMS login code. [onDone] receives the server's timing info on
     * success, or null plus a readable error message on failure.
     */
    fun requestOtp(
        rawServerUrl: String,
        phone: String,
        onDone: (OtpRequestResponse?, String?) -> Unit,
    ) {
        viewModelScope.launch {
            try {
                val result = container.repository.requestOtp(rawServerUrl, phone)
                onDone(result, null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(null, e.toUserMessage())
            }
        }
    }

    /** Verifies an SMS code and signs in. [onDone] receives null on success or a readable error. */
    fun loginWithOtp(
        rawServerUrl: String,
        phone: String,
        code: String,
        onDone: (String?) -> Unit,
    ) {
        viewModelScope.launch {
            try {
                val user = container.repository.verifyOtp(rawServerUrl, phone, code)
                finishLogin(user)
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    /** Saves the signed-in user's username/phone. [onDone] receives null on success or an error. */
    fun updateProfile(username: String, phone: String?, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                val user = container.repository.updateProfile(username, phone)
                _uiState.update { it.copy(username = user.username, phone = user.phone) }
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    private fun finishLogin(user: UserDto) {
        // Transfers from any previous session are stale.
        container.transferManager.cancelAndClearAll()
        container.autoSyncManager.ensureScheduled()
        _uiState.update { current ->
            current.copy(
                loggedIn = true,
                username = user.username,
                phone = user.phone,
                serverUrl = container.secureStore.baseUrl,
                loginMessage = null,
                sessionId = current.sessionId + 1,
            )
        }
    }

    /** User-initiated sign out from Settings. */
    fun logout() = signOut(message = null)

    private fun signOut(message: String?) {
        // Capture display values before the session (token) is cleared; the
        // server URL and username intentionally survive to prefill the login form.
        val serverUrl = container.secureStore.baseUrl
        val username = container.secureStore.username
        _uiState.update {
            it.copy(
                loggedIn = false,
                serverUrl = serverUrl,
                username = username,
                phone = null,
                loginMessage = message,
            )
        }
        container.transferManager.cancelAndClearAll()
        container.autoSyncManager.disable()
        viewModelScope.launch { container.repository.logout() }
    }
}

class AppViewModelFactory(private val container: AppContainer) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T = when {
        modelClass.isAssignableFrom(AppViewModel::class.java) -> AppViewModel(container) as T
        modelClass.isAssignableFrom(FilesViewModel::class.java) -> FilesViewModel(container) as T
        else -> throw IllegalArgumentException("Unknown ViewModel class: ${modelClass.name}")
    }
}
