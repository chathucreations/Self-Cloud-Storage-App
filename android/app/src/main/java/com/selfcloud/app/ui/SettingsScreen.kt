package com.selfcloud.app.ui

import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.CloudUpload
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Phone
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import androidx.documentfile.provider.DocumentFile
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.selfcloud.app.AppContainer
import com.selfcloud.app.BuildConfig
import com.selfcloud.app.data.local.TransferStatus
import com.selfcloud.app.ui.components.ActivityIndicatorButton
import com.selfcloud.app.ui.components.DeveloperCredit
import com.selfcloud.app.ui.components.formatRelativeTime
import com.selfcloud.app.ui.theme.LocalStatusPalette
import kotlinx.coroutines.launch

/**
 * Account + Auto-Sync settings. The profile (username + SMS phone number) can be
 * edited in place; signing out returns to the login screen with the server URL
 * and username prefilled.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    container: AppContainer,
    appViewModel: AppViewModel,
    onOpenActivity: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val appState by appViewModel.uiState.collectAsStateWithLifecycle()
    val transfers by container.transferManager.transfers.collectAsStateWithLifecycle()
    val autoSync by container.autoSyncManager.state.collectAsStateWithLifecycle()
    var showLogoutConfirm by remember { mutableStateOf(false) }
    var showProfileDialog by remember { mutableStateOf(false) }

    if (showProfileDialog) {
        EditProfileDialog(
            initialUsername = appState.username.orEmpty(),
            initialPhone = appState.phone,
            onDismiss = { showProfileDialog = false },
            onSave = { username, phone, onDone ->
                appViewModel.updateProfile(username, phone) { message ->
                    onDone(message)
                    if (message == null) {
                        scope.launch { snackbarHostState.showSnackbar("Profile updated.") }
                    }
                }
            },
        )
    }

    val folderPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        if (uri != null) {
            try {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: Exception) {
                // Without a persistable grant background sync cannot read the folder later.
                scope.launch {
                    snackbarHostState.showSnackbar("This folder can’t be kept for background access. Choose a folder on local storage or a cloud provider that supports it.")
                }
                return@rememberLauncherForActivityResult
            }
            val name = DocumentFile.fromTreeUri(context, uri)?.name?.takeIf { it.isNotBlank() } ?: "Phone folder"
            container.autoSyncManager.enable(uri, name)
            scope.launch {
                snackbarHostState.showSnackbar(
                    "Auto-sync enabled for “$name”. The first backup starts as soon as the network allows.",
                )
            }
        }
    }

    if (showLogoutConfirm) {
        AlertDialog(
            onDismissRequest = { showLogoutConfirm = false },
            shape = RoundedCornerShape(20.dp),
            title = { Text("Sign out?", fontWeight = FontWeight.SemiBold) },
            text = {
                Text(
                    "Signing out removes the access token from this device, stops Auto-Sync and cancels pending transfers. " +
                        "Files already on your server are not affected.",
                )
            },
            dismissButton = {
                TextButton(onClick = { showLogoutConfirm = false }) { Text("Cancel") }
            },
            confirmButton = {
                Button(
                    onClick = {
                        showLogoutConfirm = false
                        appViewModel.logout()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError,
                    ),
                ) {
                    Text("Sign out")
                }
            },
        )
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                title = {
                    Text(
                        text = "Settings",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.SemiBold,
                    )
                },
                actions = {
                    ActivityIndicatorButton(transfers = transfers, onClick = onOpenActivity)
                },
            )
        },
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(top = 4.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            // ---- Account ---------------------------------------------------------
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = autoSyncInitial(appState.username),
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = appState.username ?: "Signed in",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = appState.serverUrl ?: "",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = appState.phone?.let { "Phone +$it" } ?: "No phone number linked",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(Modifier.height(14.dp))
                Button(
                    onClick = { showProfileDialog = true },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                ) {
                    Icon(Icons.Rounded.Person, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Edit profile")
                }
                Spacer(Modifier.height(8.dp))
                OutlinedButton(
                    onClick = { showLogoutConfirm = true },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.45f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) {
                    Icon(Icons.AutoMirrored.Rounded.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Sign out")
                }
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Add a phone number to sign in with a 6-digit SMS code instead of your password. " +
                        "To change the server address, sign out and edit the details on the sign-in screen. " +
                        "Signing out revokes the access token on the server.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            // ---- Auto-sync -------------------------------------------------------
            SectionCard {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.primaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Sync,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Auto-sync", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = "Back up a phone folder to your server",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = autoSync.enabled,
                        onCheckedChange = { checked ->
                            if (checked) {
                                val savedUri = autoSync.folderUri
                                if (savedUri.isNullOrBlank()) {
                                    folderPicker.launch(null)
                                } else {
                                    container.autoSyncManager.enable(
                                        Uri.parse(savedUri),
                                        autoSync.folderName ?: "Phone folder",
                                    )
                                }
                            } else {
                                container.autoSyncManager.disable()
                            }
                        },
                    )
                }

                Spacer(Modifier.height(12.dp))
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Spacer(Modifier.height(4.dp))

                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Icon(
                        imageVector = Icons.Rounded.Folder,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = autoSync.folderName ?: "No folder selected",
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Medium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = if (autoSync.folderUri == null) {
                                "Choose a folder on this device to back up"
                            } else {
                                "Mirrored to “Mobile Sync / ${autoSync.folderName ?: "Phone folder"}” on the server"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    TextButton(onClick = { folderPicker.launch(null) }) {
                        Text(if (autoSync.folderName == null) "Choose" else "Change")
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Icon(
                        imageVector = Icons.Rounded.Wifi,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                    Spacer(Modifier.width(10.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Only on Wi-Fi", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                        Text(
                            text = "Wait for an unmetered connection instead of using mobile data",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Switch(
                        checked = autoSync.wifiOnly,
                        onCheckedChange = { container.autoSyncManager.setWifiOnly(it) },
                    )
                }

                Spacer(Modifier.height(6.dp))
                AutoSyncStatusBox(
                    isSyncing = autoSync.isSyncing,
                    enabled = autoSync.enabled,
                    wifiOnly = autoSync.wifiOnly,
                    lastSyncSuccess = autoSync.lastSyncSuccess,
                    lastSyncAt = autoSync.lastSyncAt,
                    lastSyncMessage = autoSync.lastSyncMessage,
                )

                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(
                        onClick = {
                            container.autoSyncManager.runNow()
                            scope.launch {
                                snackbarHostState.showSnackbar("Sync requested. It starts as soon as the network allows.")
                            }
                        },
                        enabled = autoSync.enabled && !autoSync.folderUri.isNullOrBlank() && !autoSync.isSyncing,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Icon(Icons.Rounded.Sync, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Sync now")
                    }
                    OutlinedButton(
                        onClick = onOpenActivity,
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Icon(Icons.Rounded.CloudUpload, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Activity")
                    }
                }

                Spacer(Modifier.height(12.dp))
                Text(
                    text = "SelfCloud scans the selected folder, hashes each file locally and uploads only new or changed files. " +
                        "WorkManager runs this about every 15 minutes when the network condition is met. " +
                        "Deletions are not mirrored and server-side edits are not copied back to the phone.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            // ---- Transfer activity shortcut -------------------------------------
            val activeCount = transfers.count { it.isActive }
            val failedCount = transfers.count { it.status == TransferStatus.FAILED }
            val doneCount = transfers.count { it.status == TransferStatus.SYNCED }
            SectionCard {
                Row(
                    modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenActivity),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.secondaryContainer),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.CloudUpload,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSecondaryContainer,
                            modifier = Modifier.size(22.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Transfer activity", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        val parts = buildList {
                            if (activeCount > 0) add("$activeCount in progress")
                            if (failedCount > 0) add("$failedCount failed")
                            if (doneCount > 0) add("$doneCount done")
                        }
                        Text(
                            text = parts.joinToString(" · ").ifEmpty { "Uploads and downloads appear here" },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Icon(
                        imageVector = Icons.Rounded.ChevronRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            SectionCard {
                DeveloperCredit(modifier = Modifier.fillMaxWidth())
            }

            Text(
                text = "SelfCloud for Android · version ${BuildConfig.VERSION_NAME}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
            )
        }
    }
}

private fun autoSyncInitial(username: String?): String {
    val trimmed = username.orEmpty().trim()
    return (trimmed.firstOrNull()?.uppercaseChar() ?: 'U').toString()
}

/**
 * In-place profile editor for the signed-in user: username plus an optional
 * phone number (sent as "" when cleared, because Gson drops null fields).
 */
@Composable
private fun EditProfileDialog(
    initialUsername: String,
    initialPhone: String?,
    onDismiss: () -> Unit,
    onSave: (username: String, phone: String?, onDone: (String?) -> Unit) -> Unit,
) {
    var username by remember { mutableStateOf(initialUsername) }
    var phone by remember { mutableStateOf(initialPhone?.let { "+$it" }.orEmpty()) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        shape = RoundedCornerShape(20.dp),
        title = { Text("Edit profile", fontWeight = FontWeight.SemiBold) },
        text = {
            Column {
                if (!error.isNullOrBlank()) {
                    Text(
                        text = error ?: "",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                    Spacer(Modifier.height(10.dp))
                }
                OutlinedTextField(
                    value = username,
                    onValueChange = { username = it; error = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Username") },
                    leadingIcon = { Icon(Icons.Rounded.Person, contentDescription = null) },
                    singleLine = true,
                    enabled = !saving,
                    shape = RoundedCornerShape(12.dp),
                )
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it; error = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Phone number") },
                    placeholder = { Text("+94 70 326 8696") },
                    leadingIcon = { Icon(Icons.Rounded.Phone, contentDescription = null) },
                    singleLine = true,
                    enabled = !saving,
                    shape = RoundedCornerShape(12.dp),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Used for SMS sign-in codes. Leave it empty to remove the number.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !saving) { Text("Cancel") }
        },
        confirmButton = {
            Button(
                onClick = {
                    val name = username.trim()
                    if (name.isEmpty()) {
                        error = "Enter a username."
                        return@Button
                    }
                    error = null
                    saving = true
                    onSave(name, phone.trim().takeIf { it.isNotEmpty() }) { message ->
                        saving = false
                        if (message == null) onDismiss() else error = message
                    }
                },
                enabled = !saving,
            ) {
                if (saving) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text("Saving…")
                } else {
                    Text("Save")
                }
            }
        },
    )
}

@Composable
private fun SectionCard(content: @Composable ColumnScope.() -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(modifier = Modifier.padding(16.dp), content = content)
    }
}

@Composable
private fun AutoSyncStatusBox(
    isSyncing: Boolean,
    enabled: Boolean,
    wifiOnly: Boolean,
    lastSyncSuccess: Boolean?,
    lastSyncAt: Long?,
    lastSyncMessage: String?,
) {
    val palette = LocalStatusPalette.current
    val title: String
    val tint: androidx.compose.ui.graphics.Color
    when {
        isSyncing -> { title = "Syncing…"; tint = palette.uploading }
        lastSyncSuccess == true -> { title = "Last sync succeeded"; tint = palette.synced }
        lastSyncSuccess == false -> { title = "Last sync failed"; tint = palette.failed }
        enabled -> { title = "Ready to sync"; tint = MaterialTheme.colorScheme.primary }
        else -> { title = "Auto-sync is off"; tint = MaterialTheme.colorScheme.onSurfaceVariant }
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(modifier = Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                when {
                    isSyncing -> CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    lastSyncSuccess == true -> Icon(
                        imageVector = Icons.Rounded.CheckCircle,
                        contentDescription = null,
                        tint = tint,
                        modifier = Modifier.size(18.dp),
                    )
                    lastSyncSuccess == false -> Icon(
                        imageVector = Icons.Rounded.Error,
                        contentDescription = null,
                        tint = tint,
                        modifier = Modifier.size(18.dp),
                    )
                    else -> Icon(
                        imageVector = Icons.Rounded.Schedule,
                        contentDescription = null,
                        tint = tint,
                        modifier = Modifier.size(18.dp),
                    )
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    text = title,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                )
                if (lastSyncAt != null && !isSyncing) {
                    Text(
                        text = formatRelativeTime(lastSyncAt),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            val detail: String? = when {
                isSyncing -> null
                !lastSyncMessage.isNullOrBlank() -> lastSyncMessage
                enabled && lastSyncAt == null -> if (wifiOnly) {
                    "Waiting for Wi-Fi for the first backup. You can also tap Sync now."
                } else {
                    "Tap Sync now to run the first backup."
                }
                else -> null
            }
            if (detail != null) {
                Spacer(Modifier.height(5.dp))
                Text(
                    text = detail,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (!isSyncing && lastSyncSuccess == false) palette.failed else MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
