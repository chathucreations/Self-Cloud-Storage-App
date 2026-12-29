# SelfCloud for Android

Native Android client for the SelfCloud server: Kotlin, Jetpack Compose
(Material 3), Retrofit/OkHttp, Room, WorkManager, Coil, EncryptedSharedPreferences.

- Package: `com.selfcloud.app` · min SDK 26 · compile/target SDK 34 · version 1.0.0
- Toolchain: AGP 8.5.2, Gradle 8.7, Kotlin 1.9.24, Compose compiler 1.5.14,
  Compose BOM 2024.06.00, Java 17 bytecode

## Features

**Sign in / account**

- Login with Server URL and either **Password** (username + password) or
  **Phone code**: enter the phone number linked to the account, request a
  6-digit SMS code (`POST /api/auth/otp/request`, with resend countdown and
  generic "if the number is linked…" hint), then verify it
  (`POST /api/auth/otp/verify`). Both get the same session payload; the profile
  is shown once signed in. The URL accepts `host`, `http://host`,
  `https://host`, optional port and path; a trailing slash is trimmed. No
  query string or fragment.
- Server URL, username, linked phone number and bearer token are stored in
  `EncryptedSharedPreferences` (AES-256 GCM values, master key in the Android
  Keystore).
- **Edit profile** from Settings: change the username and add, update or remove
  the SMS phone number (`PATCH /api/auth/me`; clearing sends `phone: ""`).
  Changing the phone invalidates open codes on the server. The server/account
  can also be changed by signing out: the login screen keeps the URL and
  username prefilled.
- Signing out clears the local session immediately (token, phone, transfers,
  auto-sync), asks the server to revoke the token best-effort, and returns to
  the login screen with the URL and username prefilled (password mode).
- Any `401` from an authenticated call clears the session and returns to the
  login screen with an explanatory notice. The public calls (`login`,
  `otp/request`, `otp/verify`, and logout) never send a bearer token and are
  excluded from this interception, so a wrong password or expired code does not
  trigger a session-expired notice.
- `android:allowBackup="false"` so credentials are not included in device
  backups.

**Files tab**

- Start folder `My Drive` with breadcrumb navigation.
- List / grid toggle; sort by name, modified date, size or type, ascending or
  descending; filter All / Files / Folders; search across every folder
  (debounced, submit for an immediate search). Search and filter state are
  kept while browsing.
- Each row shows a type icon or an image thumbnail, name, size, modified date
  and a sync badge: **Synced**, **Pending**, **Uploading** (with percentage) or
  **Failed** (with the error message and Retry / Dismiss buttons).
- Pending, uploading and failed uploads for the current folder appear at the
  top of the list as placeholders until the server confirms them, then the
  real server item replaces them.
- Upload multiple files from the system document picker (SAF). Transfers are
  queued and uploaded one at a time; progress updates live in the row, the
  active-transfers bar and the Activity sheet.
- Download any file to a location you choose (SAF "create document"), with
  live progress.
- Tap a folder to open it; tap an image for a full-screen preview (with
  Download); tap a PDF to open it in a viewer app (downloaded to the app
  cache and shared through `FileProvider`); other files show an info dialog
  with Download.
- Item menu: Download (files), Share (files only; shows **Public link** once
  the file is public), Rename, Move (folder picker; a folder cannot be moved
  into itself), Delete (recursive warning for folders).
- **Public share links** (files only): the Share dialog loads the current share
  state (`GET /api/files/{id}/share`). **Make public** calls
  `POST /api/files/{id}/share` and shows the returned link with **Copy link**
  (Android clipboard + "Public link copied." toast) and **Share link** (system
  share sheet). While public, the file shows a **Public** badge in list and grid
  views and reopening the dialog shows the active link. **Stop sharing** calls
  `DELETE /api/files/{id}/share` and the old link stops working immediately.
- Back closes search, navigates to the parent folder, or lets the system leave
  the app.
- A refresh button in the top bar reloads the current folder; error and empty
  states also offer Retry/Try again, and the list reloads automatically after
  uploads and mutations complete.

**Activity**

- The cloud indicator in the top bar shows active and failed transfer counts.
- The Activity sheet lists uploads and downloads with progress, status,
  errors, retry for failed uploads, dismiss for individual rows and "Clear
  finished". History is persisted in a Room database (`selfcloud.db`).

**Settings**

- Account card with username, server URL, linked phone number (or "No phone
  number linked"), **Edit profile** dialog (username + phone) and sign-out.
  The phone drives phone-code login; leaving it empty removes it.
- **Auto-Sync**: pick a phone folder with the system folder picker (SAF), then
  SelfCloud mirrors it one-way to `Mobile Sync/<folder name>` on the server.
  See [Auto-Sync](#auto-sync) below.
- Transfer activity shortcut and app version.

## Building

### Android Studio

Open the `android/` directory as a project. Android Studio (Ladybug or newer)
will use the bundled JDK and the Gradle wrapper (8.7). Install SDK Platform 34
and a matching Build-Tools if prompted, then Run ▶ on a device or emulator.

### Command line

Requirements:

- JDK 17 or newer (Android Studio's `jbr` works; JDK 21 is what was used here)
- Android SDK with Platform 34 and Build-Tools 34.0.0+ (`ANDROID_HOME` or
  `local.properties` with `sdk.dir=...`)

```powershell
# Windows PowerShell
cd android
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'   # or your JDK 17+ home
.\gradlew.bat assembleDebug
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

```bash
# macOS / Linux
cd android
JAVA_HOME="/path/to/jdk17" ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.
`android/local.properties` is machine-specific and git-ignored; create it with
your SDK path if the environment variable is not set.

For a release build, configure a signing keystore in `app/build.gradle.kts`
(the `release` build type currently uses the debug signing defaults, does not
enable minification, and is not meant for distribution as-is).

Dependencies are resolved from Google Maven and Maven Central on the first
build; a network connection is required for that first sync.

## First run and server URL

| Where the server runs | URL to enter |
| --- | --- |
| Android emulator, server on the same PC | `http://10.0.2.2:3000` |
| Physical phone on the same Wi-Fi, server on a PC/VPS | `http://<server-LAN-IP>:3000` |
| Server behind HTTPS (recommended for the internet) | `https://cloud.example.com` |

The app allows cleartext HTTP (`android:usesCleartextTraffic="true"` in the
manifest) so self-hosted LAN servers work without extra setup. The bearer token
is sent on every request, so use HTTPS whenever the network is not trusted; if
your server is HTTPS-only, you can remove the cleartext flag from the manifest.
For the server to be reachable from a phone, it must listen on an interface the
phone can reach (default `HOST=0.0.0.0`) and the host firewall must allow the
port.

A login error is shown inline on the login screen (wrong credentials, rate
limited, unreachable server, invalid URL, invalid/expired code, SMS not
configured or gateway failure). Phone-code login needs the server to have
`SMS_API_TOKEN` configured and the account to have a phone number linked in
**Edit profile**; the server answers the request generically for unknown
numbers, in which case no SMS is sent. Passwords and SMS codes are never
stored; after sign-out only the URL and username remain prefilled (the cached
phone number is cleared).

## How transfers and sync badges work

- Manual uploads use the server's default behaviour: duplicate names are
  auto-renamed (`name (1).ext`). The upload task records progress and status in
  Room and posts the file once; a failed upload can be retried from the row or
  the Activity sheet. `TransferManager` runs uploads sequentially behind a
  shared mutex so manual uploads and auto-sync never interleave on the wire.
- Downloads and PDF previews stream to a destination URI or to
  `cacheDir/previews/`; PDF previews are opened with an `ACTION_VIEW` intent
  through `FileProvider` (`<applicationId>.fileprovider`).
- Image thumbnails and the full-screen preview use Coil with the app's
  authenticated OkHttp client. URLs include the item version (`?inline=1&v=<version>`)
  so replacing a file busts the cache.
- The server is the source of truth for server items (always "Synced" once
  listed). Local-only states exist only for in-flight or failed uploads; a
  failed placeholder disappears from the list when dismissed or when it
  succeeds.

## Auto-Sync

Settings → Auto-Sync mirrors one chosen phone folder **one-way** (phone → server):

1. Turn the switch on (or tap Choose/Change) and pick a folder in the system
   picker. The app takes a persistable read permission for the folder tree, so
   background work can still read it later.
2. SelfCloud schedules a unique periodic WorkManager job every **15 minutes**
   (the platform minimum) and also runs an immediate one-off sync.
3. "Only on Wi-Fi" (on by default) constrains both jobs to an unmetered
   network. "Sync now" requests an immediate run subject to the same network
   constraint.
4. Each run scans the selected tree (up to **5,000 items**), canonicalizes
   names the same way as the server (NFC, control characters removed,
   trailing dots/spaces trimmed, `/` and `\` replaced with `_`, 200-character
   limit), computes SHA-256 per file, finds or creates `Mobile Sync` and
   `Mobile Sync/<folder name>` on the server, calls `POST /api/sync/compare`
   in `backup` mode, creates missing folders shallow-first, and uploads new or
   changed files (changed files are overwritten in place, incrementing their
   version).
5. Deletions are **not** propagated in either direction: deleting a file on the
   phone leaves the server copy, and deleting it on the server does not delete
   the phone copy. Remote edits are not downloaded back to the phone. Duplicate
   local names that collapse after canonicalization are skipped and counted.
6. The status box shows syncing, success/failure, relative time of the last
   run and a summary (`N uploaded, M failed ...`). Turning the switch off
   cancels the WorkManager jobs but keeps the chosen folder URI so re-enabling
   is one tap. Signing out disables auto-sync and cancels its work; the saved
   folder selection stays for the next login on this device.

Notes and limits:

- Auto-sync uploads appear in the Activity history as well.
- If the folder grant is revoked or the folder is deleted, the next run fails
  with a message asking you to choose the folder again.
- The 5,000-item cap keeps each run (and the compare payload) bounded; folders
  larger than that need a smaller selection.
- Wi-Fi-only depends on Android's network capabilities; metered Wi-Fi hotspots
  are treated as metered by the platform.

## Security notes

- **At rest on the device:** URL, username, phone number, token and user id
  live in `EncryptedSharedPreferences` (`selfcloud_secure_prefs`) encrypted with
  AES-256-GCM / AES-256-SIV keys held in the Android Keystore; SMS codes are
  never stored. Auto-sync
  preferences (folder URI/name, Wi-Fi-only flag, last result) are in ordinary
  app-private SharedPreferences; transfer history is in a private Room
  database. App data is not backed up (`allowBackup=false`).
- **In transit:** the token is sent as `Authorization: Bearer ...` on every
  authenticated API call and on content downloads/thumbnails; the public login
  and OTP endpoints are called without it. Use HTTPS outside a trusted LAN;
  cleartext HTTP is enabled in the manifest for convenience on LANs and can be
  disabled for HTTPS-only deployments.
- **Sign-out:** local session and transfers are cleared first; the server
  revoke call is best-effort with an explicit header. Auto-sync is disabled.
- **Tokens:** opaque random strings; the server stores only their SHA-256 and
  expires them after `TOKEN_TTL_DAYS`.
- **Public share links:** a public link (`/s/<token>`) is a bearer-like secret —
  anyone who has it can view and download that file without signing in. The app
  only makes a file public after the user confirms, copies the link to the
  clipboard / shares it explicitly, and lets the owner revoke it at any time.
- **PDF previews:** cached files are written to the app's private cache and
  shared read-only through a non-exported `FileProvider`.

## Source map

```
android/app/src/main/java/com/selfcloud/app/
├── MainActivity.kt              edge-to-edge Compose host; login vs signed-in shell
├── SelfCloudApplication.kt      Application + Coil ImageLoader (shared OkHttp, auth)
├── AppContainer.kt              manual dependency graph
├── data/
│   ├── SecureStore.kt           EncryptedSharedPreferences session storage
│   ├── CloudRepository.kt       all API calls, logout, inline content URLs
│   ├── TransferManager.kt       sequential upload queue, downloads, Room-backed history
│   ├── AutoSyncManager.kt       auto-sync prefs + WorkManager scheduling
│   ├── AutoSyncEngine.kt        SAF scan, canonical names, SHA-256, compare + upload
│   ├── local/                   Room entities/DAO/database (transfers)
│   └── remote/                  Retrofit CloudApi, DTOs, AuthInterceptor, errors
├── work/AutoSyncWorker.kt       WorkManager CoroutineWorker calling AutoSyncEngine
└── ui/
    ├── AppViewModel.kt          login/OTP/profile/logout/session state
    ├── FilesViewModel.kt        file list state, search/sort/filter, actions, events
    ├── LoginScreen.kt           sign-in form (Password / Phone code tabs)
    ├── MainScreen.kt            signed-in shell: Files/Settings tabs + Activity sheet
    ├── FilesScreen.kt           file list/grid, top bar, dialogs, pickers, previews
    ├── SettingsScreen.kt        account, Edit profile dialog, auto-sync, activity shortcut
    ├── ActivitySheet.kt         transfer activity bottom sheet
    ├── components/Common.kt     badges, icons, formatting, activity widgets
    └── theme/Theme.kt           light/dark Material 3 color schemes
```

`FilesScreen` renders rows from one model that merges server items with local
pending/uploads/failed transfers for the current folder; dialogs cover new
folder, rename, move, delete, share, image preview and file info. The Activity sheet
is hosted by `MainScreen` so it can be opened from either tab's top bar.

## Troubleshooting

| Symptom | Things to check |
| --- | --- |
| "Couldn't reach the server" on login | Server running? Use `http://10.0.2.2:3000` from the emulator, the LAN IP from a phone (not `localhost`), host firewall allows the port, and the URL has no `/api` suffix |
| Login fails with wrong credentials | Username/password case; rate limit is 30 failed attempts per 15 minutes per IP (server answers `429`) |
| Phone-code login says SMS is not configured | Server has no `SMS_API_TOKEN` (or `SMS_ENABLED=false`); password login keeps working |
| No SMS arrives after "Send code" | The number must be linked in **Edit profile** and entered in international or local `0…` format; unknown numbers get the same generic response by design. Wait for the resend countdown (`OTP_COOLDOWN_SECONDS`) and check the server can reach the SMS gateway |
| "Incorrect verification code" | Code is wrong (`details.attemptsRemaining` is shown); after `OTP_MAX_ATTEMPTS` wrong guesses request a new code. Codes also expire (`OTP_TTL_SECONDS`) and a newer request replaces older codes |
| "Session has expired" or bounced to login | Token expired (`TOKEN_TTL_DAYS`), revoked elsewhere, or server data was reset; sign in again |
| Upload says file is too large | Raise `MAX_FILE_SIZE_MB` on the server (and any proxy body limit, e.g. nginx `client_max_body_size`) |
| Auto-sync says waiting for Wi-Fi | Connect to Wi-Fi, turn "Only on Wi-Fi" off, or tap "Sync now" |
| Auto-sync asks to choose the folder again | The SAF grant was revoked or the folder moved/deleted; pick it again in Settings |
| PDF does not open | No PDF viewer app installed; use Download instead |
| Copied public link points at `localhost` or the wrong host / `http` | Set `PUBLIC_BASE_URL` on the server to its public https URL (e.g. `https://cloud.example.com`) and restart it; otherwise the link is derived from the request the app made |
| Shared link says "Link not available" | The owner stopped sharing, the file was deleted, or the link was mistyped. Reopen Share on the file and copy the current link |
| Cleartext HTTP blocked by a network policy | Serve the server over HTTPS (`https://...`) |

## Verification status

- `./gradlew assembleDebug` completes with the OTP login, profile-editing and
  public-sharing changes (Temurin JDK 17.0.21.1, Android SDK, Compose compiler)
  and produces `app/build/outputs/apk/debug/app-debug.apk` (19,549,094 bytes,
  SHA-256 `672ADC84F7A3486FBABD2AFC57BB38C262BD25B397F4874E9D503564B5632F0B`);
  the root `SelfCloud-debug.apk` is that build.
- No Android device or emulator was attached in the build environment, so
  login (password and phone code), profile editing, uploads, previews,
  auto-sync and the public-share dialog/badge/clipboard/share-sheet actions have
  not been exercised on-device here; verify those flows on real hardware before
  relying on the app. The share endpoints it calls were exercised through the
  server tests, the web UI and the Postman collection.
