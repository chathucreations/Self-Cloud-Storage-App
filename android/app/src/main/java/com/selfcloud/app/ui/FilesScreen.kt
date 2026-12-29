package com.selfcloud.app.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items as gridItems
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.InsertDriveFile
import androidx.compose.material.icons.automirrored.rounded.ViewList
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.CreateNewFolder
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Error
import androidx.compose.material.icons.rounded.Folder
import androidx.compose.material.icons.rounded.FolderOpen
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Image
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material.icons.rounded.Upload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import coil.compose.AsyncImage
import coil.compose.SubcomposeAsyncImage
import coil.request.ImageRequest
import com.selfcloud.app.AppContainer
import com.selfcloud.app.data.CloudRepository
import com.selfcloud.app.data.local.TransferDirection
import com.selfcloud.app.data.local.TransferEntity
import com.selfcloud.app.data.local.TransferStatus
import com.selfcloud.app.data.remote.ApiItem
import com.selfcloud.app.data.remote.toUserMessage
import com.selfcloud.app.ui.components.ActiveTransfersBar
import com.selfcloud.app.ui.components.ActivityIndicatorButton
import com.selfcloud.app.ui.components.FileLeading
import com.selfcloud.app.ui.components.SyncBadge
import com.selfcloud.app.ui.components.SyncUiStatus
import com.selfcloud.app.ui.components.fileExtension
import com.selfcloud.app.ui.components.fileVisual
import com.selfcloud.app.ui.components.formatBytes
import com.selfcloud.app.ui.components.formatDate
import com.selfcloud.app.ui.components.friendlyTypeLabel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

// -----------------------------------------------------------------------------
// UI models
// -----------------------------------------------------------------------------

private enum class FileAction { DOWNLOAD, SHARE, RENAME, MOVE, DELETE }

private sealed interface FileDialog {
    data object NewFolder : FileDialog
    data class Rename(val item: ApiItem) : FileDialog
    data class Delete(val item: ApiItem) : FileDialog
    data class Move(val item: ApiItem) : FileDialog
    data class Share(val item: ApiItem) : FileDialog
    data class PreviewImage(val item: ApiItem) : FileDialog
    data class FileInfo(val item: ApiItem) : FileDialog
}

/** One visible row in list/grid: either a server item (Synced) or a local upload placeholder. */
private data class FileRowModel(
    val key: String,
    val item: ApiItem? = null,
    val transfer: TransferEntity? = null,
    val name: String,
    val isFolder: Boolean,
    val mimeType: String?,
    val size: Long,
    val modifiedAtIso: String?,
    val status: SyncUiStatus,
    val progress: Int? = null,
    val error: String? = null,
    val thumbUrl: String? = null,
    val isPublic: Boolean = false,
) {
    val isTransfer: Boolean get() = transfer != null
}

private fun buildRows(
    items: List<ApiItem>,
    transfers: List<TransferEntity>,
    folderId: String,
    isSearching: Boolean,
    repository: CloudRepository,
): List<FileRowModel> {
    val rows = ArrayList<FileRowModel>(items.size + 4)
    if (!isSearching) {
        // Pending / uploading / failed uploads newest-first above the server items.
        transfers.forEach { transfer ->
            val isPlaceholder = transfer.direction == TransferDirection.UPLOAD &&
                transfer.folderId == folderId &&
                (transfer.status == TransferStatus.PENDING ||
                    transfer.status == TransferStatus.UPLOADING ||
                    transfer.status == TransferStatus.FAILED)
            if (isPlaceholder) {
                val status = when (transfer.status) {
                    TransferStatus.PENDING -> SyncUiStatus.PENDING
                    TransferStatus.UPLOADING -> SyncUiStatus.UPLOADING
                    else -> SyncUiStatus.FAILED
                }
                rows += FileRowModel(
                    key = "transfer:${transfer.id}",
                    transfer = transfer,
                    name = transfer.name,
                    isFolder = false,
                    mimeType = transfer.mimeType,
                    size = transfer.bytesTotal,
                    modifiedAtIso = null,
                    status = status,
                    progress = transfer.progress,
                    error = transfer.error,
                )
            }
        }
    }
    items.forEach { item ->
        val mime = item.mimeType
        val isImage = !item.isFolder && mime.orEmpty().lowercase().startsWith("image/")
        rows += FileRowModel(
            key = item.id,
            item = item,
            name = item.name,
            isFolder = item.isFolder,
            mimeType = mime,
            size = item.size,
            modifiedAtIso = item.modifiedAt ?: item.updatedAt,
            status = SyncUiStatus.SYNCED,
            thumbUrl = if (isImage) repository.inlineContentUrl(item.id, item.version) else null,
            isPublic = item.isPublic,
        )
    }
    return rows
}

// -----------------------------------------------------------------------------
// Screen
// -----------------------------------------------------------------------------

@OptIn(ExperimentalMaterial3Api::class, ExperimentalComposeUiApi::class)
@Composable
fun FilesScreen(
    container: AppContainer,
    viewModel: FilesViewModel,
    onOpenActivity: () -> Unit,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val transfers = state.transfers
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val keyboard = LocalSoftwareKeyboardController.current
    val searchFocus = remember { FocusRequester() }

    var searchMode by rememberSaveable { mutableStateOf(false) }
    var dialog by remember { mutableStateOf<FileDialog?>(null) }
    var pendingDownload by remember { mutableStateOf<ApiItem?>(null) }

    val rows = remember(state.items, transfers, state.folderId, state.isSearching) {
        buildRows(state.items, transfers, state.folderId, state.isSearching, container.repository)
    }

    // ---- Events: snackbars + handing cached PDFs to a viewer app -------------
    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is FilesEvent.Message -> {
                    scope.launch {
                        snackbarHostState.currentSnackbarData?.dismiss()
                        snackbarHostState.showSnackbar(event.text)
                    }
                }
                is FilesEvent.OpenFile -> {
                    val intent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(event.uri, event.mimeType)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    try {
                        context.startActivity(intent)
                    } catch (_: ActivityNotFoundException) {
                        scope.launch {
                            snackbarHostState.showSnackbar("No app on this device can open PDFs. Use Download instead.")
                        }
                    }
                }
            }
        }
    }

    // ---- File pickers --------------------------------------------------------
    val downloadLauncher = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("*/*")) { uri ->
        val item = pendingDownload
        pendingDownload = null
        if (uri != null && item != null) viewModel.download(item, uri)
    }
    fun startDownload(item: ApiItem) {
        pendingDownload = item
        downloadLauncher.launch(item.name)
    }

    val uploadLauncher = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) {
            uris.forEach { uri ->
                try {
                    context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                } catch (_: Exception) {
                    // Some providers only grant a temporary read permission; the upload still works.
                }
            }
            viewModel.upload(uris)
        }
    }

    fun openRow(row: FileRowModel) {
        if (row.isTransfer) {
            onOpenActivity()
            return
        }
        val item = row.item ?: return
        when {
            item.isFolder -> {
                searchMode = false
                dialog = null
                viewModel.openFolder(item)
            }
            item.mimeType.orEmpty().lowercase().startsWith("image/") -> dialog = FileDialog.PreviewImage(item)
            item.mimeType.equals("application/pdf", ignoreCase = true) || fileExtension(item.name) == "pdf" -> viewModel.openPdf(item)
            else -> dialog = FileDialog.FileInfo(item)
        }
    }

    fun handleAction(row: FileRowModel, action: FileAction) {
        val item = row.item ?: return
        when (action) {
            FileAction.DOWNLOAD -> startDownload(item)
            FileAction.SHARE -> dialog = FileDialog.Share(item)
            FileAction.RENAME -> dialog = FileDialog.Rename(item)
            FileAction.MOVE -> dialog = FileDialog.Move(item)
            FileAction.DELETE -> dialog = FileDialog.Delete(item)
        }
    }

    BackHandler(enabled = searchMode || state.isSearching || state.searchQuery.isNotBlank() || state.breadcrumb.size > 1) {
        if (searchMode) {
            searchMode = false
            keyboard?.hide()
            viewModel.clearSearch()
        } else {
            keyboard?.hide()
            viewModel.handleBack()
        }
    }

    LaunchedEffect(searchMode) {
        if (searchMode) {
            delay(120)
            runCatching { searchFocus.requestFocus() }
        }
    }

    // ---- Scaffold --------------------------------------------------------------
    Scaffold(
        modifier = Modifier.fillMaxSize(),
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
                navigationIcon = {
                    if (searchMode) {
                        IconButton(onClick = {
                            searchMode = false
                            keyboard?.hide()
                            viewModel.clearSearch()
                        }) {
                            Icon(Icons.AutoMirrored.Rounded.ArrowBack, contentDescription = "Close search")
                        }
                    }
                },
                title = {
                    if (searchMode) {
                        TextField(
                            value = state.searchQuery,
                            onValueChange = viewModel::onSearchQueryChange,
                            modifier = Modifier.fillMaxWidth().focusRequester(searchFocus),
                            placeholder = { Text("Search all files") },
                            singleLine = true,
                            textStyle = MaterialTheme.typography.bodyLarge,
                            shape = RoundedCornerShape(12.dp),
                            colors = TextFieldDefaults.colors(
                                focusedContainerColor = Color.Transparent,
                                unfocusedContainerColor = Color.Transparent,
                                disabledContainerColor = Color.Transparent,
                                focusedIndicatorColor = Color.Transparent,
                                unfocusedIndicatorColor = Color.Transparent,
                                disabledIndicatorColor = Color.Transparent,
                            ),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                            keyboardActions = KeyboardActions(onSearch = {
                                viewModel.submitSearch()
                                keyboard?.hide()
                            }),
                        )
                    } else {
                        Column {
                            Text(
                                text = if (state.isSearching) "Search results" else state.folderName,
                                style = MaterialTheme.typography.titleLarge,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (!state.loading && state.error == null) {
                                Text(
                                    text = subtitleText(state),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                },
                actions = {
                    if (searchMode) {
                        if (state.searchQuery.isNotEmpty()) {
                            IconButton(onClick = { viewModel.onSearchQueryChange("") }) {
                                Icon(Icons.Rounded.Close, contentDescription = "Clear search text")
                            }
                        }
                        TextButton(onClick = {
                            viewModel.submitSearch()
                            keyboard?.hide()
                        }) {
                            Text("Search")
                        }
                    } else {
                        IconButton(onClick = { viewModel.refresh() }) {
                            Icon(Icons.Rounded.Refresh, contentDescription = "Refresh")
                        }
                        IconButton(onClick = { searchMode = true }) {
                            Icon(Icons.Rounded.Search, contentDescription = "Search files")
                        }
                        ActivityIndicatorButton(transfers = transfers, onClick = onOpenActivity)
                    }
                },
            )
        },
        floatingActionButton = {
            Column(
                horizontalAlignment = Alignment.End,
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                SmallFloatingActionButton(
                    onClick = { dialog = FileDialog.NewFolder },
                    containerColor = MaterialTheme.colorScheme.secondaryContainer,
                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
                ) {
                    Icon(Icons.Rounded.CreateNewFolder, contentDescription = "New folder")
                }
                ExtendedFloatingActionButton(
                    onClick = { uploadLauncher.launch(arrayOf("*/*")) },
                    icon = { Icon(Icons.Rounded.Upload, contentDescription = null) },
                    text = { Text("Upload") },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                )
            }
        },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            if (!searchMode) {
                BreadcrumbsRow(
                    state = state,
                    onCrumbClick = { crumb ->
                        viewModel.navigateTo(crumb)
                    },
                )
            }
            ControlsRow(state = state, viewModel = viewModel)
            ActiveTransfersBar(transfers = transfers, onView = onOpenActivity)
            if (state.loading && rows.isNotEmpty()) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().height(2.dp),
                    color = MaterialTheme.colorScheme.primary,
                    trackColor = MaterialTheme.colorScheme.primaryContainer,
                )
            }
            Box(modifier = Modifier.fillMaxSize()) {
                when {
                    state.loading && rows.isEmpty() -> LoadingState()
                    state.error != null && rows.isEmpty() -> ErrorState(
                        message = state.error ?: "Something went wrong.",
                        onRetry = { viewModel.refresh() },
                    )
                    rows.isEmpty() -> EmptyState(
                        state = state,
                        onClearSearch = {
                            searchMode = false
                            viewModel.clearSearch()
                        },
                        onUpload = { uploadLauncher.launch(arrayOf("*/*")) },
                        onNewFolder = { dialog = FileDialog.NewFolder },
                        onResetFilters = { viewModel.setTypeFilter("all") },
                    )
                    state.viewMode == ViewMode.LIST -> FileList(
                        rows = rows,
                        onOpen = ::openRow,
                        onAction = ::handleAction,
                        onRetryTransfer = { row -> row.transfer?.let { viewModel.retryTransfer(it.id) } },
                        onDismissTransfer = { row -> row.transfer?.let { viewModel.dismissTransfer(it.id) } },
                    )
                    else -> FileGrid(
                        rows = rows,
                        onOpen = ::openRow,
                        onAction = ::handleAction,
                        onRetryTransfer = { row -> row.transfer?.let { viewModel.retryTransfer(it.id) } },
                        onDismissTransfer = { row -> row.transfer?.let { viewModel.dismissTransfer(it.id) } },
                    )
                }
            }
        }
    }

    // ---- Dialogs ---------------------------------------------------------------
    when (val current = dialog) {
        null -> Unit
        FileDialog.NewFolder -> TextInputDialog(
            title = "New folder",
            label = "Folder name",
            initialValue = "",
            confirmLabel = "Create folder",
            helperText = if (state.isSearching) "The folder will be created inside “${state.folderName}”." else "Folders keep files organized. Names must be unique in this folder.",
            onDismiss = { dialog = null },
            onConfirm = { name, done -> viewModel.createFolder(name, done) },
        )
        is FileDialog.Rename -> TextInputDialog(
            title = if (current.item.isFolder) "Rename folder" else "Rename file",
            label = "Name",
            initialValue = current.item.name,
            confirmLabel = "Rename",
            helperText = "Names must be unique inside a folder.",
            onDismiss = { dialog = null },
            onConfirm = { name, done ->
                if (name == current.item.name) {
                    done(null)
                } else {
                    viewModel.renameItem(current.item, name, done)
                }
            },
        )
        is FileDialog.Delete -> DeleteDialog(
            item = current.item,
            onDismiss = { dialog = null },
            onConfirm = { done -> viewModel.deleteItem(current.item, done) },
        )
        is FileDialog.Move -> MoveDialog(
            item = current.item,
            container = container,
            onDismiss = { dialog = null },
            onMove = { parentId, done -> viewModel.moveItem(current.item, parentId, done) },
        )
        is FileDialog.Share -> ShareDialog(
            item = current.item,
            viewModel = viewModel,
            onDismiss = { dialog = null },
        )
        is FileDialog.PreviewImage -> ImagePreviewDialog(
            item = current.item,
            url = container.repository.inlineContentUrl(current.item.id, current.item.version),
            onDismiss = { dialog = null },
            onDownload = { startDownload(current.item) },
        )
        is FileDialog.FileInfo -> FileInfoDialog(
            item = current.item,
            onDismiss = { dialog = null },
            onDownload = { startDownload(current.item) },
        )
    }
}

private fun subtitleText(state: FilesUiState): String {
    if (state.isSearching) return "Search across all folders"
    val count = state.items.size
    return "$count ${if (count == 1) "item" else "items"}"
}

// -----------------------------------------------------------------------------
// Breadcrumbs + controls
// -----------------------------------------------------------------------------

@Composable
private fun BreadcrumbsRow(state: FilesUiState, onCrumbClick: (ApiItem) -> Unit) {
    val scroll = rememberScrollState()
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(scroll)
            .padding(horizontal = 12.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (state.isSearching) {
            Text(
                text = "Showing matches for “${state.activeSearch}” in every folder",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 4.dp, vertical = 6.dp),
            )
        } else {
            state.breadcrumb.forEachIndexed { index, crumb ->
                if (index > 0) {
                    Icon(
                        imageVector = Icons.Rounded.ChevronRight,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(16.dp),
                    )
                }
                val isLast = index == state.breadcrumb.lastIndex
                val fg = if (isLast) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (isLast) MaterialTheme.colorScheme.secondaryContainer else Color.Transparent)
                        .clickable(enabled = !isLast) { onCrumbClick(crumb) }
                        .padding(horizontal = 8.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (index == 0) {
                        Icon(
                            imageVector = Icons.Rounded.FolderOpen,
                            contentDescription = null,
                            tint = fg,
                            modifier = Modifier.size(15.dp),
                        )
                        Spacer(Modifier.width(4.dp))
                    }
                    Text(
                        text = crumb.name,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = if (isLast) FontWeight.SemiBold else FontWeight.Normal,
                        color = fg,
                        maxLines = 1,
                    )
                }
            }
        }
    }
    LaunchedEffect(state.breadcrumb, state.isSearching) {
        if (!state.isSearching) {
            delay(60)
            if (scroll.maxValue > 0) scroll.animateScrollTo(scroll.maxValue)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ControlsRow(state: FilesUiState, viewModel: FilesViewModel) {
    var sortMenu by remember { mutableStateOf(false) }
    Row(
        modifier = Modifier.fillMaxWidth().padding(start = 12.dp, end = 6.dp, top = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            modifier = Modifier.weight(1f).horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TypeChip("All", state.typeFilter == "all") { viewModel.setTypeFilter("all") }
            TypeChip("Files", state.typeFilter == "file") { viewModel.setTypeFilter("file") }
            TypeChip("Folders", state.typeFilter == "folder") { viewModel.setTypeFilter("folder") }
        }

        Box {
            TextButton(
                onClick = { sortMenu = true },
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
            ) {
                Icon(Icons.Rounded.SwapVert, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(2.dp))
                Text(sortLabel(state.sort, state.order), style = MaterialTheme.typography.labelMedium)
            }
            DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                listOf("name" to "Name", "modified" to "Modified", "size" to "Size", "type" to "Type").forEach { (key, label) ->
                    DropdownMenuItem(
                        text = {
                            Text(
                                text = label,
                                fontWeight = if (state.sort == key) FontWeight.SemiBold else FontWeight.Normal,
                            )
                        },
                        trailingIcon = {
                            if (state.sort == key) {
                                Icon(
                                    imageVector = Icons.Rounded.Check,
                                    contentDescription = "Selected",
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        },
                        onClick = {
                            sortMenu = false
                            viewModel.setSort(key)
                        },
                    )
                }
                HorizontalDivider()
                DropdownMenuItem(
                    text = { Text(if (state.order == "asc") "Ascending" else "Descending") },
                    leadingIcon = {
                        Icon(
                            imageVector = if (state.order == "asc") Icons.Rounded.ArrowUpward else Icons.Rounded.ArrowDownward,
                            contentDescription = null,
                            modifier = Modifier.size(18.dp),
                        )
                    },
                    trailingIcon = { Text("Reverse", style = MaterialTheme.typography.labelSmall) },
                    onClick = {
                        sortMenu = false
                        viewModel.toggleOrder()
                    },
                )
            }
        }

        IconButton(onClick = { viewModel.toggleViewMode() }, modifier = Modifier.size(38.dp)) {
            Icon(
                imageVector = if (state.viewMode == ViewMode.LIST) Icons.Rounded.GridView else Icons.AutoMirrored.Rounded.ViewList,
                contentDescription = if (state.viewMode == ViewMode.LIST) "Switch to grid view" else "Switch to list view",
                modifier = Modifier.size(21.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TypeChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(label, style = MaterialTheme.typography.labelMedium) },
        shape = RoundedCornerShape(50),
    )
}

private fun sortLabel(sort: String, order: String): String {
    val name = when (sort) {
        "modified" -> "Modified"
        "size" -> "Size"
        "type" -> "Type"
        else -> "Name"
    }
    return if (order == "asc") "$name ↑" else "$name ↓"
}

// -----------------------------------------------------------------------------
// Loading / error / empty states
// -----------------------------------------------------------------------------

@Composable
private fun LoadingState() {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        CircularProgressIndicator()
        Spacer(Modifier.height(14.dp))
        Text(
            text = "Loading files…",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ErrorState(message: String, onRetry: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .size(76.dp)
                .clip(RoundedCornerShape(24.dp))
                .background(MaterialTheme.colorScheme.errorContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Rounded.CloudOff,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onErrorContainer,
                modifier = Modifier.size(36.dp),
            )
        }
        Spacer(Modifier.height(18.dp))
        Text("Couldn’t load files", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(6.dp))
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(18.dp))
        Button(onClick = onRetry) {
            Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text("Try again")
        }
    }
}

@Composable
private fun EmptyState(
    state: FilesUiState,
    onClearSearch: () -> Unit,
    onUpload: () -> Unit,
    onNewFolder: () -> Unit,
    onResetFilters: () -> Unit,
) {
    val searching = state.isSearching || state.searchQuery.isNotBlank()
    val title: String
    val body: String
    when {
        searching -> {
            title = "No matches found"
            body = "Nothing named “${state.activeSearch.ifBlank { state.searchQuery }}” was found. " +
                "Try a different word or clear the filters."
        }
        state.typeFilter == "folder" -> {
            title = "No folders here yet"
            body = "Create a folder to start organizing this space."
        }
        state.typeFilter == "file" -> {
            title = "No files here yet"
            body = "Upload files from your device to see them here."
        }
        state.folderId == "root" -> {
            title = "Your drive is ready"
            body = "Upload files from your phone or tablet. Enable Auto-Sync in Settings to back up a phone folder over Wi-Fi automatically."
        }
        else -> {
            title = "This folder is empty"
            body = "Upload files or create a folder here. You can also drag files onto the SelfCloud web app."
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 32.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(
            modifier = Modifier
                .size(84.dp)
                .clip(RoundedCornerShape(28.dp))
                .background(MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = when {
                    searching -> Icons.Rounded.Search
                    state.typeFilter == "folder" -> Icons.Rounded.Folder
                    state.typeFilter == "file" -> Icons.AutoMirrored.Rounded.InsertDriveFile
                    else -> Icons.Rounded.CreateNewFolder
                },
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onPrimaryContainer,
                modifier = Modifier.size(40.dp),
            )
        }
        Spacer(Modifier.height(20.dp))
        Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(
            text = body,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        if (searching) {
            Button(onClick = onClearSearch) { Text("Clear search") }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (state.typeFilter != "folder") {
                    Button(onClick = onUpload) {
                        Icon(Icons.Rounded.Upload, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Upload files")
                    }
                }
                if (state.typeFilter != "file") {
                    OutlinedButton(onClick = onNewFolder) {
                        Icon(Icons.Rounded.CreateNewFolder, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("New folder")
                    }
                }
            }
            if (state.typeFilter != "all") {
                Spacer(Modifier.height(6.dp))
                TextButton(onClick = onResetFilters) { Text("Show all items") }
            }
        }
    }
}

// -----------------------------------------------------------------------------
// List view
// -----------------------------------------------------------------------------

@Composable
private fun FileList(
    rows: List<FileRowModel>,
    onOpen: (FileRowModel) -> Unit,
    onAction: (FileRowModel, FileAction) -> Unit,
    onRetryTransfer: (FileRowModel) -> Unit,
    onDismissTransfer: (FileRowModel) -> Unit,
) {
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 104.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        items(rows, key = { it.key }) { row ->
            FileListRow(
                row = row,
                onOpen = { onOpen(row) },
                onAction = { onAction(row, it) },
                onRetryTransfer = { onRetryTransfer(row) },
                onDismissTransfer = { onDismissTransfer(row) },
            )
        }
    }
}

@Composable
private fun FileListRow(
    row: FileRowModel,
    onOpen: () -> Unit,
    onAction: (FileAction) -> Unit,
    onRetryTransfer: () -> Unit,
    onDismissTransfer: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    Surface(
        onClick = onOpen,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 10.dp, end = 2.dp, top = 9.dp, bottom = 9.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FileLeading(
                name = row.name,
                mimeType = row.mimeType,
                isFolder = row.isFolder,
                thumbUrl = row.thumbUrl,
                size = 44.dp,
            )
            Spacer(Modifier.width(11.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = row.name,
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    SyncBadge(status = row.status, progress = row.progress)
                    Spacer(Modifier.width(6.dp))
                    val meta = if (row.isFolder) {
                        formatDate(row.modifiedAtIso)
                    } else {
                        "${formatBytes(row.size)} · ${formatDate(row.modifiedAtIso)}"
                    }
                    Text(
                        text = meta,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (row.isPublic) {
                        Spacer(Modifier.width(6.dp))
                        PublicBadge()
                    }
                }
                if (row.isTransfer) {
                    Spacer(Modifier.height(6.dp))
                    when (row.status) {
                        SyncUiStatus.UPLOADING -> LinearProgressIndicator(
                            progress = { (row.progress ?: 0).coerceIn(0, 100) / 100f },
                            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                            color = MaterialTheme.colorScheme.primary,
                            trackColor = MaterialTheme.colorScheme.primaryContainer,
                        )
                        SyncUiStatus.PENDING -> LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            trackColor = MaterialTheme.colorScheme.surfaceVariant,
                        )
                        SyncUiStatus.FAILED -> Text(
                            text = row.error ?: "Upload failed.",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.error,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        else -> Unit
                    }
                }
            }
            when {
                row.isTransfer && row.status == SyncUiStatus.FAILED -> {
                    IconButton(onClick = onRetryTransfer, modifier = Modifier.size(36.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "Retry upload ${row.name}",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                    IconButton(onClick = onDismissTransfer, modifier = Modifier.size(36.dp)) {
                        Icon(
                            imageVector = Icons.Rounded.Close,
                            contentDescription = "Remove failed upload ${row.name}",
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp),
                        )
                    }
                }
                row.isTransfer -> Spacer(Modifier.width(10.dp))
                else -> {
                    Box {
                        IconButton(onClick = { menu = true }, modifier = Modifier.size(38.dp)) {
                            Icon(
                                imageVector = Icons.Rounded.MoreVert,
                                contentDescription = "Actions for ${row.name}",
                                modifier = Modifier.size(20.dp),
                            )
                        }
                        RowMenu(
                            expanded = menu,
                            onDismiss = { menu = false },
                            isFolder = row.isFolder,
                            isPublic = row.isPublic,
                            onAction = { action ->
                                menu = false
                                onAction(action)
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RowMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    isFolder: Boolean,
    isPublic: Boolean,
    onAction: (FileAction) -> Unit,
) {
    DropdownMenu(expanded = expanded, onDismissRequest = onDismiss) {
        if (!isFolder) {
            DropdownMenuItem(
                text = { Text("Download") },
                leadingIcon = { Icon(Icons.Rounded.Download, contentDescription = null) },
                onClick = { onAction(FileAction.DOWNLOAD) },
            )
            DropdownMenuItem(
                text = { Text(if (isPublic) "Public link" else "Share") },
                leadingIcon = { Icon(Icons.Rounded.Share, contentDescription = null) },
                onClick = { onAction(FileAction.SHARE) },
            )
        }
        DropdownMenuItem(
            text = { Text("Rename") },
            leadingIcon = { Icon(Icons.Rounded.Edit, contentDescription = null) },
            onClick = { onAction(FileAction.RENAME) },
        )
        DropdownMenuItem(
            text = { Text("Move") },
            leadingIcon = { Icon(Icons.Rounded.FolderOpen, contentDescription = null) },
            onClick = { onAction(FileAction.MOVE) },
        )
        DropdownMenuItem(
            text = { Text("Delete", color = MaterialTheme.colorScheme.error) },
            leadingIcon = { Icon(Icons.Rounded.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error) },
            onClick = { onAction(FileAction.DELETE) },
        )
    }
}

// -----------------------------------------------------------------------------
// Grid view
// -----------------------------------------------------------------------------

@Composable
private fun FileGrid(
    rows: List<FileRowModel>,
    onOpen: (FileRowModel) -> Unit,
    onAction: (FileRowModel, FileAction) -> Unit,
    onRetryTransfer: (FileRowModel) -> Unit,
    onDismissTransfer: (FileRowModel) -> Unit,
) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = 156.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 6.dp, bottom = 104.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        gridItems(rows, key = { it.key }) { row ->
            FileGridCard(
                row = row,
                onOpen = { onOpen(row) },
                onAction = { onAction(row, it) },
                onRetryTransfer = { onRetryTransfer(row) },
                onDismissTransfer = { onDismissTransfer(row) },
            )
        }
    }
}

@Composable
private fun FileGridCard(
    row: FileRowModel,
    onOpen: () -> Unit,
    onAction: (FileAction) -> Unit,
    onRetryTransfer: () -> Unit,
    onDismissTransfer: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    val visual = fileVisual(row.name, row.mimeType, row.isFolder)
    Surface(
        onClick = onOpen,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(96.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(visual.tint.copy(alpha = 0.12f)),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = visual.icon,
                    contentDescription = friendlyTypeLabel(row.name, row.mimeType, row.isFolder),
                    tint = visual.tint,
                    modifier = Modifier.size(40.dp),
                )
                if (row.thumbUrl != null) {
                    AsyncImage(
                        model = ImageRequest.Builder(LocalContext.current).data(row.thumbUrl).crossfade(true).build(),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.matchParentSize(),
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.Top) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = row.name,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        minLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(2.dp))
                    val meta = if (row.isFolder) "Folder" else formatBytes(row.size)
                    Text(
                        text = "$meta · ${formatDate(row.modifiedAtIso)}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                when {
                    row.isTransfer && row.status == SyncUiStatus.FAILED -> {
                        IconButton(onClick = onRetryTransfer, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = Icons.Rounded.Refresh,
                                contentDescription = "Retry upload ${row.name}",
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                        IconButton(onClick = onDismissTransfer, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = Icons.Rounded.Close,
                                contentDescription = "Remove failed upload ${row.name}",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                    row.isTransfer -> Unit
                    else -> Box {
                        IconButton(onClick = { menu = true }, modifier = Modifier.size(30.dp)) {
                            Icon(
                                imageVector = Icons.Rounded.MoreVert,
                                contentDescription = "Actions for ${row.name}",
                                modifier = Modifier.size(18.dp),
                            )
                        }
                        RowMenu(
                            expanded = menu,
                            onDismiss = { menu = false },
                            isFolder = row.isFolder,
                            isPublic = row.isPublic,
                            onAction = { action ->
                                menu = false
                                onAction(action)
                            },
                        )
                    }
                }
            }
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                SyncBadge(status = row.status, progress = row.progress)
                if (row.isPublic) {
                    Spacer(Modifier.width(6.dp))
                    PublicBadge()
                }
                if (row.isTransfer && row.status == SyncUiStatus.UPLOADING) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        text = "${(row.progress ?: 0).coerceIn(0, 100)}%",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (row.isTransfer) {
                Spacer(Modifier.height(6.dp))
                when (row.status) {
                    SyncUiStatus.UPLOADING -> LinearProgressIndicator(
                        progress = { (row.progress ?: 0).coerceIn(0, 100) / 100f },
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = MaterialTheme.colorScheme.primary,
                        trackColor = MaterialTheme.colorScheme.primaryContainer,
                    )
                    SyncUiStatus.PENDING -> LinearProgressIndicator(
                        modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        trackColor = MaterialTheme.colorScheme.surfaceVariant,
                    )
                    SyncUiStatus.FAILED -> Text(
                        text = row.error ?: "Upload failed.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    else -> Unit
                }
            }
        }
    }
}

@Composable
private fun PublicBadge(modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(999.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(11.dp))
            Spacer(Modifier.width(3.dp))
            Text("Public", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.SemiBold)
        }
    }
}

// -----------------------------------------------------------------------------
// Dialogs
// -----------------------------------------------------------------------------

@Composable
private fun ShareDialog(
    item: ApiItem,
    viewModel: FilesViewModel,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var shared by remember { mutableStateOf(item.isPublic) }
    var shareUrl by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(item.id) {
        viewModel.loadShareState(item) { state, message ->
            loading = false
            if (state != null) {
                shared = state.shared
                shareUrl = state.shareUrl
                error = null
            } else {
                error = message
            }
        }
    }

    val url = shareUrl
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        shape = RoundedCornerShape(20.dp),
        icon = {
            Box(
                modifier = Modifier
                    .size(52.dp)
                    .clip(RoundedCornerShape(16.dp))
                    .background(MaterialTheme.colorScheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Share,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.size(24.dp),
                )
            }
        },
        title = {
            Text(
                text = if (!loading && shared) "Public link" else "Share file",
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
            )
        },
        text = {
            Column(modifier = Modifier.fillMaxWidth()) {
                when {
                    loading -> {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            Spacer(Modifier.width(10.dp))
                            Text("Checking sharing status…", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                    shared && url != null -> {
                        Text(
                            text = "“${item.name}” is public. Anyone with this link can view and download it.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        Spacer(Modifier.height(12.dp))
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            SelectionContainer {
                                Text(
                                    text = url,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(10.dp))
                        OutlinedButton(
                            onClick = {
                                val intent = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, item.name)
                                    putExtra(Intent.EXTRA_TEXT, url)
                                }
                                try {
                                    context.startActivity(Intent.createChooser(intent, "Share public link"))
                                } catch (_: ActivityNotFoundException) {
                                    Toast.makeText(context, "No app can share this link.", Toast.LENGTH_SHORT).show()
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
                        ) {
                            Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Share link", maxLines = 1)
                        }
                        Spacer(Modifier.height(2.dp))
                        TextButton(
                            onClick = {
                                if (busy) return@TextButton
                                error = null
                                busy = true
                                viewModel.disableShare(item) { message ->
                                    busy = false
                                    if (message != null) {
                                        error = message
                                    } else {
                                        onDismiss()
                                    }
                                }
                            },
                            enabled = !busy,
                            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = null, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (busy) "Stopping…" else "Stop sharing")
                        }
                        Text(
                            text = "Stop sharing to turn the link off for everyone.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    shared && url == null -> {
                        Text(
                            text = "This file is public, but the link could not be loaded. Close and try again.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                    }
                    else -> {
                        Text(
                            text = "Make “${item.name}” public to get a link you can send to anyone?",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = "Anyone with the link can view and download this file without signing in. You can stop sharing at any time and the link stops working immediately.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                if (!error.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(error ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) {
                Text(if (!loading && shared && url != null) "Close" else "Cancel")
            }
        },
        confirmButton = {
            when {
                loading -> Unit
                shared && url != null -> {
                    Button(
                        onClick = {
                            val clipboard = context.getSystemService(ClipboardManager::class.java)
                            if (clipboard != null) {
                                clipboard.setPrimaryClip(ClipData.newPlainText("SelfCloud public link", url))
                                Toast.makeText(context, "Public link copied.", Toast.LENGTH_SHORT).show()
                            } else {
                                error = "Clipboard is not available on this device."
                            }
                        },
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 8.dp),
                    ) {
                        Icon(Icons.Rounded.ContentCopy, contentDescription = null, modifier = Modifier.size(17.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Copy link", maxLines = 1)
                    }
                }
                shared -> Unit
                else -> {
                    Button(
                        onClick = {
                            if (busy) return@Button
                            error = null
                            busy = true
                            viewModel.enableShare(item) { state, message ->
                                busy = false
                                if (state != null) {
                                    shared = state.shared
                                    shareUrl = state.shareUrl
                                    error = null
                                } else {
                                    error = message
                                }
                            }
                        },
                        enabled = !busy,
                    ) {
                        if (busy) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary,
                            )
                        } else {
                            Icon(Icons.Rounded.Share, contentDescription = null, modifier = Modifier.size(17.dp))
                        }
                        Spacer(Modifier.width(8.dp))
                        Text(if (busy) "Making public…" else "Make public")
                    }
                }
            }
        },
    )
}

@Composable
private fun TextInputDialog(
    title: String,
    label: String,
    initialValue: String,
    confirmLabel: String,
    helperText: String,
    onDismiss: () -> Unit,
    onConfirm: (String, (String?) -> Unit) -> Unit,
) {
    var value by remember(title, initialValue) { mutableStateOf(initialValue) }
    var error by remember(title) { mutableStateOf<String?>(null) }
    var busy by remember(title) { mutableStateOf(false) }
    val focusRequester = remember { FocusRequester() }

    LaunchedEffect(title) {
        delay(120)
        runCatching { focusRequester.requestFocus() }
    }

    fun submit() {
        if (busy) return
        val trimmed = value.trim()
        if (trimmed.isEmpty()) {
            error = "Please enter a name."
            return
        }
        error = null
        busy = true
        onConfirm(trimmed) { message ->
            busy = false
            if (message != null) error = message else onDismiss()
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        shape = RoundedCornerShape(20.dp),
        title = { Text(title, fontWeight = FontWeight.SemiBold) },
        text = {
            Column {
                OutlinedTextField(
                    value = value,
                    onValueChange = {
                        value = it
                        if (error != null) error = null
                    },
                    modifier = Modifier.fillMaxWidth().focusRequester(focusRequester),
                    label = { Text(label) },
                    singleLine = true,
                    enabled = !busy,
                    isError = error != null,
                    shape = RoundedCornerShape(12.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { submit() }),
                )
                if (!error.isNullOrBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = error ?: "",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                } else if (helperText.isNotBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = helperText,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") }
        },
        confirmButton = {
            Button(onClick = { submit() }, enabled = !busy && value.isNotBlank()) {
                if (busy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary,
                    )
                    Spacer(Modifier.width(8.dp))
                }
                Text(confirmLabel)
            }
        },
    )
}

@Composable
private fun DeleteDialog(
    item: ApiItem,
    onDismiss: () -> Unit,
    onConfirm: ((String?) -> Unit) -> Unit,
) {
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val palette = com.selfcloud.app.ui.theme.LocalStatusPalette.current

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        shape = RoundedCornerShape(20.dp),
        icon = {
            Box(
                modifier = Modifier.size(52.dp).clip(RoundedCornerShape(16.dp)).background(palette.failedContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Delete,
                    contentDescription = null,
                    tint = palette.failed,
                    modifier = Modifier.size(26.dp),
                )
            }
        },
        title = { Text(if (item.isFolder) "Delete folder?" else "Delete file?", fontWeight = FontWeight.SemiBold) },
        text = {
            Column {
                Text(
                    text = if (item.isFolder) {
                        "“${item.name}” and everything inside it will be permanently deleted from your SelfCloud server."
                    } else {
                        "“${item.name}” will be permanently deleted from your SelfCloud server."
                    },
                    style = MaterialTheme.typography.bodyMedium,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "This cannot be undone.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (!error.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(error ?: "", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (busy) return@Button
                    error = null
                    busy = true
                    onConfirm { message ->
                        busy = false
                        if (message != null) error = message else onDismiss()
                    }
                },
                enabled = !busy,
                colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.error,
                    contentColor = MaterialTheme.colorScheme.onError,
                ),
            ) {
                if (busy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onError,
                    )
                } else {
                    Icon(Icons.Rounded.Delete, contentDescription = null, modifier = Modifier.size(17.dp))
                }
                Spacer(Modifier.width(8.dp))
                Text(if (item.isFolder) "Delete folder" else "Delete")
            }
        },
    )
}

@Composable
private fun FileInfoDialog(item: ApiItem, onDismiss: () -> Unit, onDownload: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = RoundedCornerShape(20.dp),
        icon = { FileLeading(name = item.name, mimeType = item.mimeType, isFolder = false, size = 56.dp, corner = 16.dp) },
        title = {
            Text(
                text = item.name,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
        },
        text = {
            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "${friendlyTypeLabel(item.name, item.mimeType, false)} · ${formatBytes(item.size)}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    text = "Modified ${formatDate(item.modifiedAt ?: item.updatedAt)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    text = "Preview is available for images and PDFs. Download this file to open it with another app.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Close") }
        },
        confirmButton = {
            Button(onClick = {
                onDismiss()
                onDownload()
            }) {
                Icon(Icons.Rounded.Download, contentDescription = null, modifier = Modifier.size(17.dp))
                Spacer(Modifier.width(8.dp))
                Text("Download")
            }
        },
    )
}

@Composable
private fun ImagePreviewDialog(
    item: ApiItem,
    url: String,
    onDismiss: () -> Unit,
    onDownload: () -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = Color(0xFF0B1220)) {
            Column(modifier = Modifier.fillMaxSize().systemBarsPadding()) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Rounded.Close, contentDescription = "Close preview", tint = Color.White)
                    }
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = item.name,
                            color = Color.White,
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "${formatBytes(item.size)} · ${formatDate(item.modifiedAt ?: item.updatedAt)}",
                            color = Color.White.copy(alpha = 0.65f),
                            style = MaterialTheme.typography.labelSmall,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    IconButton(onClick = onDownload) {
                        Icon(Icons.Rounded.Download, contentDescription = "Download ${item.name}", tint = Color.White)
                    }
                }
                Box(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 8.dp).padding(bottom = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    SubcomposeAsyncImage(
                        model = ImageRequest.Builder(LocalContext.current).data(url).crossfade(true).build(),
                        contentDescription = item.name,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.fillMaxSize(),
                        loading = {
                            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator(color = Color.White)
                            }
                        },
                        error = {
                            Column(
                                modifier = Modifier.fillMaxSize().padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.Image,
                                    contentDescription = null,
                                    tint = Color.White.copy(alpha = 0.6f),
                                    modifier = Modifier.size(48.dp),
                                )
                                Spacer(Modifier.height(10.dp))
                                Text("Couldn’t load this image", color = Color.White, style = MaterialTheme.typography.titleMedium)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = "The file may be damaged or in a format this device can’t display. You can still download it.",
                                    color = Color.White.copy(alpha = 0.7f),
                                    style = MaterialTheme.typography.bodySmall,
                                    textAlign = TextAlign.Center,
                                )
                            }
                        },
                    )
                }
            }
        }
    }
}

@Composable
private fun MoveDialog(
    item: ApiItem,
    container: AppContainer,
    onDismiss: () -> Unit,
    onMove: (parentId: String, done: (String?) -> Unit) -> Unit,
) {
    val currentParent = item.parentId ?: "root"
    var folderId by remember { mutableStateOf(currentParent) }
    var crumbs by remember { mutableStateOf(listOf("root" to "My Drive")) }
    var folders by remember { mutableStateOf<List<ApiItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var moveError by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var reloadKey by remember { mutableIntStateOf(0) }

    LaunchedEffect(folderId, reloadKey) {
        loading = true
        loadError = null
        moveError = null
        try {
            val response = container.repository.listFiles(
                folderId = folderId,
                sort = "name",
                order = "asc",
                type = "folder",
                limit = 500,
            )
            crumbs = response.breadcrumb.map { it.id to it.name }.ifEmpty { listOf("root" to "My Drive") }
            // A folder cannot be moved into itself.
            folders = response.items.filterNot { item.isFolder && it.id == item.id }
            loading = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loading = false
            folders = emptyList()
            loadError = e.toUserMessage()
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        shape = RoundedCornerShape(20.dp),
        title = {
            Text(
                text = "Move “${item.name}”",
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        },
        text = {
            Column(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = "Choose a destination folder.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(8.dp))
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState())
                                .padding(horizontal = 8.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            crumbs.forEachIndexed { index, (id, name) ->
                                if (index > 0) {
                                    Icon(
                                        imageVector = Icons.Rounded.ChevronRight,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(15.dp),
                                    )
                                }
                                val isLast = index == crumbs.lastIndex
                                Text(
                                    text = name,
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = if (isLast) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (isLast) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(6.dp))
                                        .clickable(enabled = !isLast) { folderId = id }
                                        .padding(horizontal = 6.dp, vertical = 4.dp),
                                )
                            }
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Box(modifier = Modifier.fillMaxWidth().heightIn(min = 96.dp, max = 280.dp)) {
                            when {
                                loading -> Row(
                                    modifier = Modifier.fillMaxWidth().padding(vertical = 28.dp),
                                    horizontalArrangement = Arrangement.Center,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                                    Spacer(Modifier.width(10.dp))
                                    Text("Loading folders…", style = MaterialTheme.typography.bodySmall)
                                }
                                loadError != null -> Column(
                                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                ) {
                                    Text(
                                        text = loadError ?: "Could not load folders.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        textAlign = TextAlign.Center,
                                    )
                                    Spacer(Modifier.height(6.dp))
                                    TextButton(onClick = { reloadKey += 1 }) { Text("Try again") }
                                }
                                folders.isEmpty() -> Row(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 22.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.Folder,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.size(18.dp),
                                    )
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        text = "No subfolders here. You can move the item into this folder.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                else -> LazyColumn(modifier = Modifier.fillMaxWidth()) {
                                    items(folders, key = { it.id }) { folder ->
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { folderId = folder.id }
                                                .padding(horizontal = 12.dp, vertical = 11.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Box(
                                                modifier = Modifier
                                                    .size(30.dp)
                                                    .clip(RoundedCornerShape(9.dp))
                                                    .background(MaterialTheme.colorScheme.primaryContainer),
                                                contentAlignment = Alignment.Center,
                                            ) {
                                                Icon(
                                                    imageVector = Icons.Rounded.Folder,
                                                    contentDescription = null,
                                                    tint = MaterialTheme.colorScheme.onPrimaryContainer,
                                                    modifier = Modifier.size(17.dp),
                                                )
                                            }
                                            Spacer(Modifier.width(10.dp))
                                            Text(
                                                text = folder.name,
                                                style = MaterialTheme.typography.bodyMedium,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f),
                                            )
                                            Icon(
                                                imageVector = Icons.Rounded.ChevronRight,
                                                contentDescription = "Open ${folder.name}",
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.size(18.dp),
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (!moveError.isNullOrBlank()) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        text = moveError ?: "",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss, enabled = !busy) { Text("Cancel") }
        },
        confirmButton = {
            Button(
                onClick = {
                    if (busy) return@Button
                    moveError = null
                    busy = true
                    onMove(folderId) { message ->
                        busy = false
                        if (message != null) moveError = message else onDismiss()
                    }
                },
                enabled = !loading && !busy && loadError == null && folderId != currentParent,
            ) {
                if (busy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        strokeWidth = 2.dp,
                        color = MaterialTheme.colorScheme.onPrimary,
                    )
                } else {
                    Icon(Icons.Rounded.FolderOpen, contentDescription = null, modifier = Modifier.size(17.dp))
                }
                Spacer(Modifier.width(8.dp))
                Text("Move here")
            }
        },
    )
}
