package com.selfcloud.app.ui

import android.net.Uri
import androidx.core.content.FileProvider
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.selfcloud.app.AppContainer
import com.selfcloud.app.data.local.TransferEntity
import com.selfcloud.app.data.remote.ApiException
import com.selfcloud.app.data.remote.ApiItem
import com.selfcloud.app.data.remote.ShareStateResponse
import com.selfcloud.app.data.remote.toUserMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.io.File

enum class ViewMode { LIST, GRID }

sealed interface FilesEvent {
    data class Message(val text: String) : FilesEvent
    data class OpenFile(val uri: Uri, val mimeType: String) : FilesEvent
}

private val ROOT_CRUMB = ApiItem(id = "root", type = "folder", name = "My Drive")

data class FilesUiState(
    val folderId: String = "root",
    val folderName: String = "My Drive",
    val breadcrumb: List<ApiItem> = listOf(ROOT_CRUMB),
    /** Items returned by the server for the current folder or search. */
    val items: List<ApiItem> = emptyList(),
    /** All known transfers (Activity history); pending uploads are merged into the list. */
    val transfers: List<TransferEntity> = emptyList(),
    val loading: Boolean = true,
    val error: String? = null,
    val searchQuery: String = "",
    val activeSearch: String = "",
    val sort: String = "name",
    val order: String = "asc",
    val typeFilter: String = "all",
    val viewMode: ViewMode = ViewMode.LIST,
) {
    val isSearching: Boolean get() = activeSearch.isNotBlank()
}

class FilesViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(FilesUiState())
    val state: StateFlow<FilesUiState> = _state.asStateFlow()

    private val _events = MutableSharedFlow<FilesEvent>(extraBufferCapacity = 24)
    val events: SharedFlow<FilesEvent> = _events.asSharedFlow()

    private var loadJob: Job? = null
    private var searchJob: Job? = null
    private var loadSeq = 0

    /** Set to false when the signed-in shell leaves composition (logout). */
    @Volatile
    private var active = true

    init {
        viewModelScope.launch {
            container.transferManager.transfers.collect { list ->
                _state.update { it.copy(transfers = list) }
            }
        }
        viewModelScope.launch {
            container.transferManager.uploadsCompleted.collect {
                // Only refresh when the uploads landed in the folder on screen.
                if (active && !_state.value.isSearching) refresh()
            }
        }
        refresh()
    }

    /** Called when the UI for this session is disposed so stale ViewModels stay quiet. */
    fun deactivate() {
        active = false
        searchJob?.cancel()
        loadJob?.cancel()
    }

    // ---- Loading ------------------------------------------------------------

    /** Reloads the current folder or the active search from the server. */
    fun refresh() {
        val snapshot = _state.value
        val seq = ++loadSeq
        loadJob?.cancel()
        _state.update { it.copy(loading = true, error = null) }
        loadJob = viewModelScope.launch {
            try {
                val query = snapshot.activeSearch.ifBlank { null }
                val response = container.repository.listFiles(
                    folderId = if (query == null) snapshot.folderId else null,
                    search = query,
                    sort = snapshot.sort,
                    order = snapshot.order,
                    type = snapshot.typeFilter,
                    limit = 500,
                )
                if (seq != loadSeq) return@launch
                _state.update { current ->
                    if (query == null) {
                        current.copy(
                            items = response.items,
                            folderId = response.folder?.id ?: current.folderId,
                            folderName = response.folder?.name ?: current.folderName,
                            breadcrumb = response.breadcrumb.ifEmpty { listOf(ROOT_CRUMB) },
                            loading = false,
                            error = null,
                        )
                    } else {
                        current.copy(items = response.items, loading = false, error = null)
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (seq != loadSeq) return@launch
                if (e is ApiException && e.code == "folder_not_found" && snapshot.activeSearch.isBlank()) {
                    _state.update {
                        it.copy(folderId = "root", activeSearch = "", searchQuery = "", items = emptyList())
                    }
                    emitMessage("That folder no longer exists. Returning to My Drive.")
                    loadJob = null
                    refresh()
                    return@launch
                }
                _state.update { it.copy(loading = false, error = e.toUserMessage()) }
            }
        }
    }

    // ---- Navigation ---------------------------------------------------------

    fun openFolder(folder: ApiItem) {
        searchJob?.cancel()
        _state.update {
            it.copy(
                folderId = folder.id,
                folderName = folder.name,
                breadcrumb = listOf(ROOT_CRUMB),
                items = emptyList(),
                searchQuery = "",
                activeSearch = "",
                error = null,
                loading = true,
            )
        }
        refresh()
    }

    fun navigateTo(crumb: ApiItem) {
        searchJob?.cancel()
        val current = _state.value
        val newTrail = current.breadcrumb.takeWhile { it.id != crumb.id } + crumb
        _state.update {
            it.copy(
                folderId = crumb.id,
                folderName = crumb.name,
                breadcrumb = newTrail,
                items = emptyList(),
                searchQuery = "",
                activeSearch = "",
                error = null,
                loading = true,
            )
        }
        refresh()
    }

    /** Handles system back inside the file browser. Returns true when consumed. */
    fun handleBack(): Boolean {
        val current = _state.value
        if (current.isSearching || current.searchQuery.isNotBlank()) {
            clearSearch()
            return true
        }
        if (current.breadcrumb.size > 1) {
            navigateTo(current.breadcrumb[current.breadcrumb.size - 2])
            return true
        }
        return false
    }

    // ---- Search / sort / filters -------------------------------------------

    fun onSearchQueryChange(value: String) {
        _state.update { it.copy(searchQuery = value) }
        searchJob?.cancel()
        if (value.isBlank()) {
            if (_state.value.isSearching) clearSearch()
            return
        }
        searchJob = viewModelScope.launch {
            delay(320)
            _state.update { it.copy(activeSearch = value.trim()) }
            refresh()
        }
    }

    fun submitSearch() {
        val query = _state.value.searchQuery.trim()
        searchJob?.cancel()
        if (query.isBlank()) {
            clearSearch()
            return
        }
        _state.update { it.copy(activeSearch = query) }
        refresh()
    }

    fun clearSearch() {
        searchJob?.cancel()
        val hadSearch = _state.value.isSearching || _state.value.searchQuery.isNotBlank()
        _state.update { it.copy(searchQuery = "", activeSearch = "", items = emptyList()) }
        if (hadSearch) refresh()
    }

    fun setSort(sort: String) {
        if (_state.value.sort == sort) return
        _state.update { it.copy(sort = sort) }
        refresh()
    }

    fun toggleOrder() {
        _state.update { it.copy(order = if (it.order == "asc") "desc" else "asc") }
        refresh()
    }

    fun setTypeFilter(type: String) {
        if (_state.value.typeFilter == type) return
        _state.update { it.copy(typeFilter = type) }
        refresh()
    }

    fun toggleViewMode() {
        _state.update {
            it.copy(viewMode = if (it.viewMode == ViewMode.LIST) ViewMode.GRID else ViewMode.LIST)
        }
    }

    // ---- Mutations ----------------------------------------------------------

    fun createFolder(name: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                val folder = container.repository.createFolder(name, _state.value.folderId)
                emitMessage("Folder “${folder.name}” created.")
                refresh()
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    fun renameItem(item: ApiItem, newName: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                val updated = container.repository.renameItem(item.id, newName)
                emitMessage("Renamed to “${updated.name}”.")
                refresh()
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    fun moveItem(item: ApiItem, parentId: String, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                container.repository.moveItem(item.id, parentId)
                emitMessage("Moved “${item.name}”.")
                refresh()
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    fun deleteItem(item: ApiItem, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                container.repository.deleteItem(item.id, recursive = item.isFolder)
                emitMessage("Deleted “${item.name}”.")
                refresh()
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    // ---- Public share links -------------------------------------------------

    /** Loads the authoritative share state of a file (link, or not shared yet). */
    fun loadShareState(item: ApiItem, onDone: (ShareStateResponse?, String?) -> Unit) {
        viewModelScope.launch {
            try {
                val share = container.repository.getShareState(item.id)
                updateItemShareFlag(item.id, share.shared)
                onDone(share, null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(null, e.toUserMessage())
            }
        }
    }

    fun enableShare(item: ApiItem, onDone: (ShareStateResponse?, String?) -> Unit) {
        viewModelScope.launch {
            try {
                val share = container.repository.enableShare(item.id)
                updateItemShareFlag(item.id, true)
                emitMessage("“${item.name}” is now public.")
                onDone(share, null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(null, e.toUserMessage())
            }
        }
    }

    fun disableShare(item: ApiItem, onDone: (String?) -> Unit) {
        viewModelScope.launch {
            try {
                container.repository.disableShare(item.id)
                updateItemShareFlag(item.id, false)
                emitMessage("Stopped sharing “${item.name}”. The link no longer works.")
                onDone(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                onDone(e.toUserMessage())
            }
        }
    }

    private fun updateItemShareFlag(id: String, isPublic: Boolean) {
        _state.update { current ->
            current.copy(
                items = current.items.map { if (it.id == id) it.copy(isPublic = isPublic) else it },
            )
        }
    }

    // ---- Uploads / downloads / previews ------------------------------------

    fun upload(uris: List<Uri>) {
        if (uris.isEmpty()) return
        val folderId = _state.value.folderId
        container.transferManager.enqueueManualUploads(uris, folderId)
        emitMessage("Uploading ${uris.size} ${if (uris.size == 1) "file" else "files"}…")
    }

    fun retryTransfer(transferId: String) = container.transferManager.retry(transferId)

    fun dismissTransfer(transferId: String) = container.transferManager.dismiss(transferId)

    fun clearFinishedTransfers() = container.transferManager.clearFinished()

    fun download(item: ApiItem, destination: Uri) {
        viewModelScope.launch {
            emitMessage("Downloading “${item.name}”…")
            val ok = container.transferManager.downloadToUri(item, destination)
            emitMessage(
                if (ok) "Saved “${item.name}”." else "Download failed. Open Activity for details.",
            )
        }
    }

    /** Downloads a PDF into the app cache, then asks the UI to hand it to a viewer app. */
    fun openPdf(item: ApiItem) {
        viewModelScope.launch {
            try {
                val dir = File(container.appContext.cacheDir, "previews").apply { mkdirs() }
                pruneOldPreviews(dir)
                val digest = java.security.MessageDigest.getInstance("SHA-256").digest(item.id.toByteArray())
                val safeId = digest.take(8).joinToString("") { "%02x".format(it) }
                val file = File(dir, "$safeId-${safeName(item.name, "document.pdf")}")
                val ok = container.transferManager.downloadForPreview(item, file)
                if (ok) {
                    val uri = FileProvider.getUriForFile(
                        container.appContext,
                        "${container.appContext.packageName}.fileprovider",
                        file,
                    )
                    _events.tryEmit(FilesEvent.OpenFile(uri, "application/pdf"))
                } else {
                    emitMessage("Could not prepare the PDF. Open Activity for details.")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                emitMessage(e.toUserMessage())
            }
        }
    }

    private fun pruneOldPreviews(dir: File) {
        val cutoff = System.currentTimeMillis() - PREVIEW_MAX_AGE_MS
        try {
            dir.listFiles()?.forEach { file ->
                if (file.isFile && file.lastModified() < cutoff) file.delete()
            }
        } catch (_: Exception) {
            // Cache cleanup is best-effort only.
        }
    }

    private fun safeName(raw: String, fallback: String): String {
        val cleaned = raw.replace(Regex("[^A-Za-z0-9._ -]"), "_").trim().trimEnd('.', ' ').take(80)
        return cleaned.ifBlank { fallback }
    }

    fun emitMessage(text: String) {
        _events.tryEmit(FilesEvent.Message(text))
    }

    private companion object {
        const val PREVIEW_MAX_AGE_MS = 24L * 60L * 60L * 1000L
    }
}
