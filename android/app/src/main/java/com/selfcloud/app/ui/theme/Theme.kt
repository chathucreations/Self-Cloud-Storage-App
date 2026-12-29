package com.selfcloud.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

private val LightColors = lightColorScheme(
    primary = Color(0xFF2563EB),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDBEAFE),
    onPrimaryContainer = Color(0xFF1E3A8A),
    secondary = Color(0xFF475569),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE2E8F0),
    onSecondaryContainer = Color(0xFF0F172A),
    tertiary = Color(0xFF7C3AED),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFEDE9FE),
    onTertiaryContainer = Color(0xFF4C1D95),
    background = Color(0xFFF6F8FC),
    onBackground = Color(0xFF0F172A),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF0F172A),
    surfaceVariant = Color(0xFFEEF2F7),
    onSurfaceVariant = Color(0xFF475569),
    outline = Color(0xFFCBD5E1),
    outlineVariant = Color(0xFFE2E8F0),
    error = Color(0xFFDC2626),
    onError = Color.White,
    errorContainer = Color(0xFFFEE2E2),
    onErrorContainer = Color(0xFF7F1D1D),
    surfaceContainerLow = Color(0xFFF8FAFC),
    surfaceContainer = Color(0xFFF1F5F9),
    surfaceContainerHigh = Color(0xFFE9EEF5),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF60A5FA),
    onPrimary = Color(0xFF0B1220),
    primaryContainer = Color(0xFF1E3A8A),
    onPrimaryContainer = Color(0xFFDBEAFE),
    secondary = Color(0xFF94A3B8),
    onSecondary = Color(0xFF0B1220),
    secondaryContainer = Color(0xFF1E293B),
    onSecondaryContainer = Color(0xFFE2E8F0),
    tertiary = Color(0xFFA78BFA),
    onTertiary = Color(0xFF1E1B4B),
    tertiaryContainer = Color(0xFF4C1D95),
    onTertiaryContainer = Color(0xFFEDE9FE),
    background = Color(0xFF0B1220),
    onBackground = Color(0xFFE2E8F0),
    surface = Color(0xFF111827),
    onSurface = Color(0xFFE2E8F0),
    surfaceVariant = Color(0xFF1E293B),
    onSurfaceVariant = Color(0xFF94A3B8),
    outline = Color(0xFF334155),
    outlineVariant = Color(0xFF1E293B),
    error = Color(0xFFF87171),
    onError = Color(0xFF450A0A),
    errorContainer = Color(0xFF7F1D1D),
    onErrorContainer = Color(0xFFFEE2E2),
    surfaceContainerLow = Color(0xFF0F172A),
    surfaceContainer = Color(0xFF162033),
    surfaceContainerHigh = Color(0xFF1E293B),
)

/** Semantic colors for the Sync badge (Synced / Uploading / Pending / Failed). */
@Immutable
data class StatusPalette(
    val synced: Color,
    val syncedContainer: Color,
    val uploading: Color,
    val uploadingContainer: Color,
    val pending: Color,
    val pendingContainer: Color,
    val failed: Color,
    val failedContainer: Color,
)

private val LightStatus = StatusPalette(
    synced = Color(0xFF15803D),
    syncedContainer = Color(0xFFDCFCE7),
    uploading = Color(0xFF1D4ED8),
    uploadingContainer = Color(0xFFDBEAFE),
    pending = Color(0xFF475569),
    pendingContainer = Color(0xFFE2E8F0),
    failed = Color(0xFFB91C1C),
    failedContainer = Color(0xFFFEE2E2),
)

private val DarkStatus = StatusPalette(
    synced = Color(0xFF4ADE80),
    syncedContainer = Color(0xFF14532D),
    uploading = Color(0xFF93C5FD),
    uploadingContainer = Color(0xFF1E3A8A),
    pending = Color(0xFFCBD5E1),
    pendingContainer = Color(0xFF334155),
    failed = Color(0xFFFCA5A5),
    failedContainer = Color(0xFF7F1D1D),
)

val LocalStatusPalette = staticCompositionLocalOf { LightStatus }

@Composable
fun SelfCloudTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colors = if (darkTheme) DarkColors else LightColors
    val status = if (darkTheme) DarkStatus else LightStatus
    CompositionLocalProvider(LocalStatusPalette provides status) {
        MaterialTheme(
            colorScheme = colors,
            content = content,
        )
    }
}
