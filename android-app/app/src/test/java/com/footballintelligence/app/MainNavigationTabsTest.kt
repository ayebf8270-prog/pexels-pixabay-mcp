package com.footballintelligence.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import com.footballintelligence.app.ui.FootballUiState
import com.footballintelligence.app.ui.screens.MainTab
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MainNavigationTabsTest {

    @get:Rule
    val composeTestRule = createComposeRule()

    @Test
    fun allFiveTabsRenderAndNavigateCleanly() {
        assertEquals(5, MainTab.entries.size)

        composeTestRule.setContent {
            MaterialTheme {
                FootballIntelligenceShell(
                    state = FootballUiState(),
                    onSync = {},
                    onSetLanguage = {},
                    onSetNotifyMinutes = {},
                    onSaveApiConfig = { _, _ -> },
                    onClearApiKey = {},
                    onSavePrediction = {},
                    onRunChallenger = {},
                    onExportBackup = {}
                )
            }
        }

        val tabLabels = listOf("Dashboard", "Matches", "Predictions", "Model Lab", "Settings")
        tabLabels.forEach { label ->
            composeTestRule.onNodeWithText(label).assertIsDisplayed()
        }

        // Navigate across all 5 tabs cleanly
        composeTestRule.onNodeWithText("Matches").performClick()
        composeTestRule.onNodeWithText("Exceptions").assertIsDisplayed()

        composeTestRule.onNodeWithText("Predictions").performClick()
        composeTestRule.onNodeWithText("Predictions").assertIsDisplayed()

        composeTestRule.onNodeWithText("Model Lab").performClick()
        composeTestRule.onNodeWithText("v1.4-elo-coupled-dc").assertIsDisplayed()
        composeTestRule.onNodeWithTag("analytics_list").performScrollToNode(hasText("Run Strict Holdout Audit"))
        composeTestRule.onNodeWithText("Run Strict Holdout Audit").assertIsDisplayed()

        composeTestRule.onNodeWithText("Settings").performClick()
        composeTestRule.onNodeWithText("Export JSON Backup").performScrollTo().assertIsDisplayed()
    }
}
