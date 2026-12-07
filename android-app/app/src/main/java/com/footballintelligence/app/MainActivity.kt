package com.footballintelligence.app

import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.appcompat.app.AppCompatActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Analytics
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.SportsSoccer
import androidx.compose.material.icons.filled.TrendingUp
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.footballintelligence.app.engine.PredictionOutput
import com.footballintelligence.app.ui.FootballUiState
import com.footballintelligence.app.ui.FootballViewModel
import com.footballintelligence.app.ui.screens.AnalyticsTab
import com.footballintelligence.app.ui.screens.DashboardTab
import com.footballintelligence.app.ui.screens.MainTab
import com.footballintelligence.app.ui.screens.MatchesTab
import com.footballintelligence.app.ui.screens.PredictionsTab
import com.footballintelligence.app.ui.screens.SettingsTab

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val darkColors = darkColorScheme(
            primary = Color(0xFF10B981),
            background = Color(0xFF0F172A),
            surface = Color(0xFF1E293B),
            onPrimary = Color.White,
            onBackground = Color(0xFFF1F5F9),
            onSurface = Color(0xFFF1F5F9)
        )
        setContent {
            MaterialTheme(colorScheme = darkColors) {
                val vm: FootballViewModel = viewModel()
                val state by vm.uiState.collectAsState()
                val direction = if (state.language == "ar") LayoutDirection.Rtl else LayoutDirection.Ltr
                CompositionLocalProvider(LocalLayoutDirection provides direction) {
                    FootballIntelligenceApp(state = state, vm = vm)
                }
            }
        }
    }
}

@Composable
fun FootballIntelligenceApp(state: FootballUiState, vm: FootballViewModel) {
    FootballIntelligenceShell(
        state = state,
        onSync = { vm.syncNow(forceRestart = true) },
        onSetLanguage = { vm.setLanguage(it) },
        onSetNotifyMinutes = { vm.setNotifyMinutes(it) },
        onSaveApiConfig = { key, url -> vm.saveApiConfig(key, url) },
        onClearApiKey = { vm.clearFootballDataKey() },
        onSavePrediction = { vm.savePrediction(it) },
        onRunChallenger = { vm.runChallengerEvaluation() },
        onExportBackup = { vm.exportBackup() }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FootballIntelligenceShell(
    state: FootballUiState,
    onSync: () -> Unit,
    onSetLanguage: (String) -> Unit,
    onSetNotifyMinutes: (Int) -> Unit,
    onSaveApiConfig: (String, String) -> Unit,
    onClearApiKey: () -> Unit,
    onSavePrediction: (PredictionOutput) -> Unit,
    onRunChallenger: () -> Unit,
    onExportBackup: () -> Unit
) {
    var selectedTab by remember { mutableStateOf(MainTab.DASHBOARD) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name), fontWeight = FontWeight.Bold) },
                actions = {
                    IconButton(onClick = onSync, enabled = !state.isSyncing) {
                        if (state.isSyncing) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(20.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.primary
                            )
                        } else {
                            Icon(Icons.Default.Refresh, contentDescription = stringResource(R.string.sync_data))
                        }
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = selectedTab == MainTab.DASHBOARD,
                    onClick = { selectedTab = MainTab.DASHBOARD },
                    icon = { Icon(Icons.Default.Home, null) },
                    label = { Text(stringResource(R.string.nav_dashboard), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == MainTab.MATCHES,
                    onClick = { selectedTab = MainTab.MATCHES },
                    icon = { Icon(Icons.Default.SportsSoccer, null) },
                    label = { Text(stringResource(R.string.nav_matches), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == MainTab.PREDICTIONS,
                    onClick = { selectedTab = MainTab.PREDICTIONS },
                    icon = { Icon(Icons.Default.TrendingUp, null) },
                    label = { Text(stringResource(R.string.nav_predictions), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == MainTab.ANALYTICS,
                    onClick = { selectedTab = MainTab.ANALYTICS },
                    icon = { Icon(Icons.Default.Analytics, null) },
                    label = { Text(stringResource(R.string.nav_analytics), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
                NavigationBarItem(
                    selected = selectedTab == MainTab.SETTINGS,
                    onClick = { selectedTab = MainTab.SETTINGS },
                    icon = { Icon(Icons.Default.Settings, null) },
                    label = { Text(stringResource(R.string.nav_settings), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                )
            }
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 16.dp, vertical = 12.dp)
        ) {
            if (state.isSyncing) {
                LinearProgressIndicator(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                    color = MaterialTheme.colorScheme.primary
                )
            }
            if (state.syncError != null) {
                Text(
                    text = state.syncError,
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall
                )
                Spacer(Modifier.height(8.dp))
            }

            when (selectedTab) {
                MainTab.DASHBOARD -> DashboardTab(state, onSync)
                MainTab.MATCHES -> MatchesTab(state)
                MainTab.PREDICTIONS -> PredictionsTab(state, onSavePrediction)
                MainTab.ANALYTICS -> AnalyticsTab(state, onRunChallenger)
                MainTab.SETTINGS -> SettingsTab(
                    state = state,
                    onSetLanguage = onSetLanguage,
                    onSetNotifyMinutes = onSetNotifyMinutes,
                    onSaveApiConfig = onSaveApiConfig,
                    onClearApiKey = onClearApiKey,
                    onExportBackup = onExportBackup
                )
            }
        }
    }
}
