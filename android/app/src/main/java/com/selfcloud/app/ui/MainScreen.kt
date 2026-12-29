package com.selfcloud.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.selfcloud.app.AppContainer

/**
 * Signed-in shell: Files + Settings tabs, bottom navigation and the shared
 * Activity bottom sheet (opened from the cloud indicator in either tab's top bar).
 */
@Composable
fun MainScreen(
    container: AppContainer,
    appViewModel: AppViewModel,
    filesViewModel: FilesViewModel,
) {
    val transfers by container.transferManager.transfers.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var showActivity by rememberSaveable { mutableStateOf(false) }

    // Stop background refreshes from a previous login's ViewModel.
    DisposableEffect(filesViewModel) {
        onDispose { filesViewModel.deactivate() }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Scaffold(
            modifier = Modifier.fillMaxSize(),
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            containerColor = MaterialTheme.colorScheme.background,
            bottomBar = {
                Column {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    NavigationBar(
                        containerColor = MaterialTheme.colorScheme.surface,
                        tonalElevation = 0.dp,
                    ) {
                        NavigationBarItem(
                            selected = tab == 0,
                            onClick = { tab = 0 },
                            icon = { Icon(Icons.Rounded.Folder, contentDescription = null) },
                            label = { Text("Files", fontWeight = if (tab == 0) FontWeight.SemiBold else FontWeight.Normal) },
                        )
                        NavigationBarItem(
                            selected = tab == 1,
                            onClick = { tab = 1 },
                            icon = { Icon(Icons.Rounded.Settings, contentDescription = null) },
                            label = { Text("Settings", fontWeight = if (tab == 1) FontWeight.SemiBold else FontWeight.Normal) },
                        )
                    }
                }
            },
        ) { innerPadding ->
            Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
                when (tab) {
                    0 -> FilesScreen(
                        container = container,
                        viewModel = filesViewModel,
                        onOpenActivity = { showActivity = true },
                    )
                    else -> SettingsScreen(
                        container = container,
                        appViewModel = appViewModel,
                        onOpenActivity = { showActivity = true },
                    )
                }
            }
        }

        if (showActivity) {
            ActivitySheet(
                transfers = transfers,
                onDismiss = { showActivity = false },
                onRetry = filesViewModel::retryTransfer,
                onDismissTransfer = filesViewModel::dismissTransfer,
                onClearFinished = filesViewModel::clearFinishedTransfers,
            )
        }
    }
}
