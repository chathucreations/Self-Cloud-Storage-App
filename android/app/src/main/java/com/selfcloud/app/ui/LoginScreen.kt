package com.selfcloud.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Link
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.selfcloud.app.data.remote.OtpRequestResponse
import com.selfcloud.app.ui.components.DeveloperCredit
import kotlinx.coroutines.delay

/**
 * Sign-in / server setup screen with two methods:
 *  - Password: POST /api/auth/login with username + password.
 *  - Phone code: POST /api/auth/otp/request texts a 6-digit code to the phone
 *    number linked to the account, then POST /api/auth/otp/verify exchanges it
 *    for the same bearer session.
 * On success the token is stored encrypted by [com.selfcloud.app.data.SecureStore].
 */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun LoginScreen(
    initialServerUrl: String?,
    initialUsername: String?,
    notice: String?,
    onLogin: (serverUrl: String, username: String, password: String, onDone: (String?) -> Unit) -> Unit,
    onRequestOtp: (serverUrl: String, phone: String, onDone: (OtpRequestResponse?, String?) -> Unit) -> Unit,
    onVerifyOtp: (serverUrl: String, phone: String, code: String, onDone: (String?) -> Unit) -> Unit,
) {
    var serverUrl by rememberSaveable(initialServerUrl) { mutableStateOf(initialServerUrl.orEmpty()) }
    var useOtp by rememberSaveable { mutableStateOf(false) }
    var username by rememberSaveable(initialUsername) { mutableStateOf(initialUsername.orEmpty()) }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var phone by rememberSaveable { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var codeSent by remember { mutableStateOf(false) }
    var expiresInSeconds by remember { mutableStateOf(600) }
    var cooldown by remember { mutableStateOf(0) }
    var info by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current

    // Tick the resend countdown once per second while it is running.
    LaunchedEffect(cooldown) {
        if (cooldown > 0) {
            delay(1_000)
            cooldown -= 1
        }
    }

    fun switchMode(toOtp: Boolean) {
        if (loading || sending || useOtp == toOtp) return
        useOtp = toOtp
        error = null
        info = null
        if (!toOtp) {
            codeSent = false
            code = ""
            cooldown = 0
        }
    }

    fun requestCode(resend: Boolean) {
        if (loading || sending) return
        error = null
        info = null
        when {
            serverUrl.isBlank() -> error = "Enter your server URL."
            phone.isBlank() -> error = "Enter your phone number."
            else -> {
                focusManager.clearFocus()
                keyboard?.hide()
                sending = true
                onRequestOtp(serverUrl.trim(), phone.trim()) { result, message ->
                    sending = false
                    if (result == null) {
                        error = message ?: "Could not send the verification code."
                    } else {
                        codeSent = true
                        cooldown = result.resendAfterSeconds.coerceAtLeast(0)
                        expiresInSeconds = result.expiresInSeconds
                        code = ""
                        val minutes = ((result.expiresInSeconds + 59) / 60).coerceAtLeast(1)
                        info = if (resend) {
                            "A new code was sent. Check your messages."
                        } else {
                            "If the number is linked to an account, a 6-digit code was sent. " +
                                "It expires in $minutes minute${if (minutes == 1) "" else "s"}."
                        }
                    }
                }
            }
        }
    }

    fun submit() {
        if (loading || sending) return
        if (!useOtp) {
            error = null
            when {
                serverUrl.isBlank() -> error = "Enter your server URL."
                username.isBlank() -> error = "Enter your username."
                password.isEmpty() -> error = "Enter your password."
                else -> {
                    focusManager.clearFocus()
                    keyboard?.hide()
                    loading = true
                    onLogin(serverUrl.trim(), username.trim(), password) { message ->
                        loading = false
                        if (message != null) error = message
                    }
                }
            }
            return
        }
        if (!codeSent) {
            requestCode(resend = false)
            return
        }
        error = null
        when {
            serverUrl.isBlank() -> error = "Enter your server URL."
            phone.isBlank() -> error = "Enter your phone number."
            code.length != 6 -> error = "Enter the 6-digit code from the SMS."
            else -> {
                focusManager.clearFocus()
                keyboard?.hide()
                loading = true
                onVerifyOtp(serverUrl.trim(), phone.trim(), code.trim()) { message ->
                    loading = false
                    if (message != null) error = message
                }
            }
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 28.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                modifier = Modifier
                    .size(68.dp)
                    .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(22.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.CloudUpload,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.size(36.dp),
                )
            }
            Spacer(Modifier.height(16.dp))
            Text(
                text = "SelfCloud",
                style = MaterialTheme.typography.headlineMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                text = "Your files, on your own server.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))

            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(20.dp),
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shadowElevation = 1.dp,
            ) {
                Column(modifier = Modifier.padding(18.dp)) {
                    if (!notice.isNullOrBlank()) {
                        NoticeBanner(
                            text = notice,
                            icon = Icons.Rounded.Info,
                            container = MaterialTheme.colorScheme.primaryContainer,
                            content = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                        Spacer(Modifier.height(12.dp))
                    }
                    if (!error.isNullOrBlank()) {
                        NoticeBanner(
                            text = error ?: "",
                            icon = Icons.Rounded.Error,
                            container = MaterialTheme.colorScheme.errorContainer,
                            content = MaterialTheme.colorScheme.onErrorContainer,
                        )
                        Spacer(Modifier.height(12.dp))
                    }
                    if (!info.isNullOrBlank()) {
                        NoticeBanner(
                            text = info ?: "",
                            icon = Icons.Rounded.Info,
                            container = MaterialTheme.colorScheme.primaryContainer,
                            content = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                        Spacer(Modifier.height(12.dp))
                    }

                    OutlinedTextField(
                        value = serverUrl,
                        onValueChange = { serverUrl = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("Server URL") },
                        placeholder = { Text("https://cloud.example.com") },
                        leadingIcon = { Icon(Icons.Rounded.Link, contentDescription = null) },
                        singleLine = true,
                        enabled = !loading && !sending,
                        shape = RoundedCornerShape(12.dp),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
                        keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                    )
                    Spacer(Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        FilterChip(
                            selected = !useOtp,
                            onClick = { switchMode(false) },
                            enabled = !loading && !sending,
                            label = { Text("Password") },
                            leadingIcon = {
                                Icon(Icons.Rounded.Lock, contentDescription = null, modifier = Modifier.size(16.dp))
                            },
                        )
                        FilterChip(
                            selected = useOtp,
                            onClick = { switchMode(true) },
                            enabled = !loading && !sending,
                            label = { Text("Phone code") },
                            leadingIcon = {
                                Icon(Icons.Rounded.Phone, contentDescription = null, modifier = Modifier.size(16.dp))
                            },
                        )
                    }
                    Spacer(Modifier.height(10.dp))

                    if (!useOtp) {
                        OutlinedTextField(
                            value = username,
                            onValueChange = { username = it },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text("Username") },
                            leadingIcon = { Icon(Icons.Rounded.Person, contentDescription = null) },
                            singleLine = true,
                            enabled = !loading && !sending,
                            shape = RoundedCornerShape(12.dp),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { focusManager.moveFocus(FocusDirection.Down) }),
                        )
                        Spacer(Modifier.height(10.dp))

                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text("Password") },
                            leadingIcon = { Icon(Icons.Rounded.Lock, contentDescription = null) },
                            trailingIcon = {
                                IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                    Icon(
                                        imageVector = if (passwordVisible) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                        contentDescription = if (passwordVisible) "Hide password" else "Show password",
                                    )
                                }
                            },
                            visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                            singleLine = true,
                            enabled = !loading && !sending,
                            shape = RoundedCornerShape(12.dp),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = { submit() }),
                        )
                    } else {
                        OutlinedTextField(
                            value = phone,
                            onValueChange = { value ->
                                phone = value
                                error = null
                                // Editing the number invalidates a code requested for the old one.
                                if (codeSent) {
                                    codeSent = false
                                    code = ""
                                    cooldown = 0
                                    info = null
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text("Phone number") },
                            placeholder = { Text("+94 70 326 8696") },
                            leadingIcon = { Icon(Icons.Rounded.Phone, contentDescription = null) },
                            singleLine = true,
                            enabled = !loading && !sending,
                            shape = RoundedCornerShape(12.dp),
                            keyboardOptions = KeyboardOptions(
                                keyboardType = KeyboardType.Phone,
                                imeAction = if (codeSent) ImeAction.Next else ImeAction.Done,
                            ),
                            keyboardActions = KeyboardActions(
                                onDone = { requestCode(resend = codeSent) },
                                onNext = { focusManager.moveFocus(FocusDirection.Down) },
                            ),
                        )

                        if (codeSent) {
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = code,
                                onValueChange = { raw ->
                                    code = raw.filter { it.isDigit() }.take(6)
                                    error = null
                                },
                                modifier = Modifier.fillMaxWidth(),
                                label = { Text("Verification code") },
                                placeholder = { Text("6-digit code") },
                                leadingIcon = { Icon(Icons.Rounded.Lock, contentDescription = null) },
                                singleLine = true,
                                enabled = !loading && !sending,
                                shape = RoundedCornerShape(12.dp),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.NumberPassword,
                                    imeAction = ImeAction.Done,
                                ),
                                keyboardActions = KeyboardActions(onDone = { submit() }),
                            )
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                val minutes = (expiresInSeconds / 60).coerceAtLeast(1)
                                Text(
                                    text = "Expires in about $minutes min",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f),
                                )
                                TextButton(
                                    onClick = { requestCode(resend = true) },
                                    enabled = cooldown == 0 && !sending && !loading,
                                ) {
                                    Text(if (cooldown > 0) "Resend in ${cooldown}s" else "Resend code")
                                }
                            }
                        }
                    }

                    Spacer(Modifier.height(16.dp))

                    val busy = loading || sending
                    Button(
                        onClick = { submit() },
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                        enabled = !busy,
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        if (sending || loading) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(18.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary,
                            )
                            Spacer(Modifier.width(10.dp))
                            Text(if (sending) "Sending…" else "Signing in…")
                        } else {
                            val label = when {
                                !useOtp -> "Sign in"
                                !codeSent -> "Send code"
                                else -> "Verify and sign in"
                            }
                            Text(label, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }

            Spacer(Modifier.height(18.dp))
            Row(
                modifier = Modifier.padding(horizontal = 6.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Lock,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 1.dp).size(14.dp),
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "Your access token is stored encrypted on this device. " +
                        "Sign-in codes are sent by SMS only to the number saved in your profile. " +
                        "Use an HTTPS address when connecting over the internet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Start,
                )
            }

            Spacer(Modifier.height(18.dp))
            DeveloperCredit(
                modifier = Modifier.fillMaxWidth(),
                compact = true,
                centered = true,
            )
        }
    }
}

@Composable
private fun NoticeBanner(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, container: Color, content: Color) {
    Surface(color = container, contentColor = content, shape = RoundedCornerShape(12.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(text = text, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        }
    }
}
