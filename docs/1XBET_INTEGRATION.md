# 1xBet & Bookmaker Integration Compliance Note

## Investigation Findings
1xBet does not publish an open, unauthenticated public REST developer API for personal automated match/odds retrieval, and its authenticated web/mobile endpoints are protected against automated scraping and unauthorized programmatic access.

## Implemented Compliant Architecture
In strict compliance with security and platform rules:
- **Zero Credential Storage or Scraping**: No bookmaker passwords are ever requested, stored, or transmitted; no unauthorized scraping or private endpoints are used.
- **Zero Automated Betting**: No deposits or bet placements are automated.
- **Independent Statistical Engine**: The Dixon-Coles + Elo prediction engine runs 100% independently of any bookmaker feed.
- **Market Implied Probability & Value Edge Analyzer**: Both the Web Prediction Center and Android Compose Predictions screen extract public market odds when available in permitted feeds (e.g., ESPN match metadata) and allow users to enter decimal odds manually (`Home / Draw / Away`) to compute bookmaker overround (vig), fair implied probabilities, Model Edge %, and Quarter-Kelly analytical sizing.
