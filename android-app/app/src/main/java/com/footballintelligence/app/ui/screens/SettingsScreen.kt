package com.footballintelligence.app.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.footballintelligence.app.R
import com.footballintelligence.app.ui.FootballUiState
import com.footballintelligence.app.ui.resolve

@Composable
fun SettingsTab(
    state: FootballUiState,
    onSetLanguage: (String) -> Unit,
    onSetNotifyMinutes: (Int) -> Unit,
    onSaveApiConfig: (String, String) -> Unit,
    onClearApiKey: () -> Unit,
    onExportBackup: () -> Unit
) {
    var fdKeyInput by remember { mutableStateOf("") }
    var serverUrlInput by remember(state.backendServerUrl) { mutableStateOf(state.backendServerUrl) }

    Column(
        modifier = Modifier.verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text(stringResource(R.string.language_setting), fontWeight = FontWeight.Bold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (state.language == "en") {
                Button(onClick = { onSetLanguage("en") }) {
                    Text(stringResource(R.string.lang_english))
                }
            } else {
                OutlinedButton(onClick = { onSetLanguage("en") }) {
                    Text(stringResource(R.string.lang_english))
                }
            }
            if (state.language == "ar") {
                Button(onClick = { onSetLanguage("ar") }) {
                    Text(stringResource(R.string.lang_arabic))
                }
            } else {
                OutlinedButton(onClick = { onSetLanguage("ar") }) {
                    Text(stringResource(R.string.lang_arabic))
                }
            }
        }
        Text("${stringResource(R.string.notify_timing)}: ${state.notifyMinutesBefore} ${stringResource(R.string.minutes_before)}")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(15, 30, 60).forEach { mins ->
                if (state.notifyMinutesBefore == mins) {
                    Button(onClick = { onSetNotifyMinutes(mins) }) {
                        Text(stringResource(R.string.minutes_chip, mins))
                    }
                } else {
                    OutlinedButton(onClick = { onSetNotifyMinutes(mins) }) {
                        Text(stringResource(R.string.minutes_chip, mins))
                    }
                }
            }
        }

        HorizontalDivider()
        Text(stringResource(R.string.api_keys_section), fontWeight = FontWeight.Bold)
        Text(
            text = stringResource(
                if (state.hasFootballDataKey) R.string.fd_key_configured else R.string.fd_key_not_set
            ),
            style = MaterialTheme.typography.bodySmall,
            color = if (state.hasFootballDataKey) Color(0xFF10B981) else Color(0xFFF59E0B)
        )
        OutlinedTextField(
            value = fdKeyInput,
            onValueChange = { fdKeyInput = it },
            label = { Text(stringResource(R.string.fd_key_label)) },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        OutlinedTextField(
            value = serverUrlInput,
            onValueChange = { serverUrlInput = it },
            label = { Text(stringResource(R.string.server_url_label)) },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(
                onClick = {
                    val keyToSave = fdKeyInput
                    val urlToSave = serverUrlInput
                    fdKeyInput = ""
                    onSaveApiConfig(keyToSave, urlToSave)
                }
            ) {
                Text(stringResource(R.string.save_keys_btn))
            }
            if (state.hasFootballDataKey) {
                OutlinedButton(onClick = onClearApiKey) {
                    Text(stringResource(R.string.clear_key_btn))
                }
            }
        }
        state.saveStatusMessage?.let {
            Text(
                text = it.resolve(),
                style = MaterialTheme.typography.bodySmall,
                color = Color(0xFF34D399)
            )
        }

        HorizontalDivider()
        Button(onClick = onExportBackup) {
            Text(stringResource(R.string.export_json))
        }
        state.lastExportPreview?.let {
            Text(it.resolve(), style = MaterialTheme.typography.bodySmall)
        }
    }
}
