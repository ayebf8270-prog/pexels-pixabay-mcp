import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  evaluateModelSuite,
  runCandidateChallengerSearch,
} from './src/engine/backtest.ts';
import {
  buildTeamProfile,
  computeChronologicalEloMap,
  computeLiveInPlayEstimate,
  DEFAULT_CHAMPION_PARAMS,
  predictMatch,
} from './src/engine/statistics.ts';
import type {
  ChallengerEvaluationResult,
  ModelParameters,
} from './src/engine/types.ts';
import {
  collectRealFootballData,
  fetchMatchTelemetrySummary,
  loadCachedDataset,
  SUPPORTED_LEAGUES,
  type CollectedDataset,
} from './src/server/footballCollector.ts';
import {
  runMatchIntelligenceResearch,
  semanticSearchFootball,
  type SemanticCorpusItem,
} from './src/server/geminiService.ts';

dotenv.config();

const app = express();
app.use(express.json({ limit: '1mb' }));

let activeChampionParams: ModelParameters = { ...DEFAULT_CHAMPION_PARAMS };
let lastChallengerEvaluation: ChallengerEvaluationResult | null = null;
let cachedDataset: CollectedDataset | null = loadCachedDataset();
let isRefreshing = false;

async function ensureDataset(): Promise<CollectedDataset> {
  if (cachedDataset && cachedDataset.matches.length > 0) {
    return cachedDataset;
  }
  cachedDataset = await collectRealFootballData(cachedDataset);
  return cachedDataset;
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    matchesCached: cachedDataset?.matches.length ?? 0,
    championModel: activeChampionParams.version,
    footballDataConfigured: Boolean(process.env.FOOTBALL_DATA_API_KEY?.trim()),
  });
});

let overviewMemo: { key: string; payload: any } | null = null;

app.get('/api/football/overview', async (_req, res) => {
  try {
    const dataset = await ensureDataset();
    const memoKey = `${dataset.lastCollectedAt}::${activeChampionParams.version}::${lastChallengerEvaluation?.evaluatedAt ?? 'none'}`;
    if (overviewMemo && overviewMemo.key === memoKey) {
      return res.json(overviewMemo.payload);
    }

    const completed = dataset.matches.filter((m) => m.status === 'completed');
    const eloMap = computeChronologicalEloMap(completed, activeChampionParams);

    const upcomingAndLive = dataset.matches.filter(
      (m) => m.status === 'scheduled' || m.status === 'live',
    );
    const predictions = upcomingAndLive
      .slice(0, 80)
      .map((m) => predictMatch(m, completed, activeChampionParams, eloMap));

    const suite = evaluateModelSuite(completed, activeChampionParams);

    const teamProfiles = dataset.standings.slice(0, 120).map((row) =>
      buildTeamProfile(
        row.teamId,
        row.teamName,
        row.leagueId,
        completed,
        new Date().toISOString(),
        activeChampionParams,
        eloMap,
      ),
    );

    const payload = {
      leagues: SUPPORTED_LEAGUES,
      standings: dataset.standings,
      matches: dataset.matches,
      predictions,
      teamProfiles,
      modelReports: suite.reports,
      evaluationHistory: suite.championHistory.slice(0, 120),
      activeChampionParams,
      lastChallengerEvaluation,
      lastCollectedAt: dataset.lastCollectedAt,
      sourceErrors: dataset.sourceErrors,
    };
    overviewMemo = { key: memoKey, payload };

    res.json(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load football overview';
    res.status(500).json({ error: message });
  }
});

app.post('/api/football/refresh', async (_req, res) => {
  if (isRefreshing) {
    return res.status(429).json({ error: 'Data collection refresh already in progress.' });
  }
  isRefreshing = true;
  try {
    cachedDataset = await collectRealFootballData(cachedDataset);
    overviewMemo = null;
    res.json({
      ok: true,
      matchesCount: cachedDataset.matches.length,
      standingsCount: cachedDataset.standings.length,
      lastCollectedAt: cachedDataset.lastCollectedAt,
      sourceErrors: cachedDataset.sourceErrors,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Refresh failed';
    res.status(500).json({ error: message });
  } finally {
    isRefreshing = false;
  }
});

app.get('/api/football/match/:leagueId/:externalId/summary', async (req, res) => {
  try {
    const { leagueId, externalId } = req.params;
    const validLeague = SUPPORTED_LEAGUES.some((l) => l.id === leagueId);
    if (!validLeague || !/^[a-zA-Z0-9_-]{1,64}$/.test(externalId)) {
      return res.status(400).json({ error: 'Invalid leagueId or externalId' });
    }

    const dataset = await ensureDataset();
    const matchId = `${leagueId}:${externalId}`;
    const match = dataset.matches.find((m) => m.id === matchId);
    const summary = await fetchMatchTelemetrySummary(leagueId, externalId);

    let liveEstimate = null;
    if (match) {
      const completed = dataset.matches.filter((m) => m.status === 'completed');
      const prePred = predictMatch(match, completed, activeChampionParams);
      const enrichedMatch = { ...match, liveTelemetry: summary.liveTelemetry };
      liveEstimate = computeLiveInPlayEstimate(enrichedMatch, prePred);
    }

    res.json({
      matchId,
      ...summary,
      liveEstimate,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch live match telemetry';
    res.status(502).json({ error: message });
  }
});

app.post('/api/models/evaluate-challenger', async (_req, res) => {
  try {
    const dataset = await ensureDataset();
    const completed = dataset.matches.filter((m) => m.status === 'completed');
    const result = runCandidateChallengerSearch(completed, activeChampionParams);
    activeChampionParams = result.bestParams;
    lastChallengerEvaluation = result.evaluation;
    overviewMemo = null;
    const suite = evaluateModelSuite(completed, activeChampionParams);

    res.json({
      evaluation: result.evaluation,
      activeChampionParams,
      modelReports: suite.reports,
      evaluationHistory: suite.championHistory.slice(0, 120),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Challenger evaluation failed';
    res.status(500).json({ error: message });
  }
});

app.post('/api/ai/semantic-match', async (req, res) => {
  try {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query || query.length > 300) {
      return res.status(400).json({ error: 'Query must be a non-empty string under 300 chars.' });
    }
    const dataset = await ensureDataset();
    const completed = dataset.matches.filter((m) => m.status === 'completed');
    const eloMap = computeChronologicalEloMap(completed, activeChampionParams);

    const corpus: SemanticCorpusItem[] = [];
    for (const row of dataset.standings.slice(0, 70)) {
      const prof = buildTeamProfile(
        row.teamId,
        row.teamName,
        row.leagueId,
        completed,
        new Date().toISOString(),
        activeChampionParams,
        eloMap,
      );
      corpus.push({
        id: `team:${row.teamId}`,
        kind: 'team',
        title: row.teamName,
        subtitle: `Rank #${row.rank} · Elo ${prof.eloRating} · L5 ${prof.last5.formString || 'N/A'}`,
        leagueId: row.leagueId,
        text: `${row.teamName} in ${row.leagueId}, rank ${row.rank}, Elo rating ${prof.eloRating}, attack strength ${prof.attackStrength}, defense weakness ${prof.defenseWeakness}, goals scored avg ${prof.last10.goalsScoredAvg}, conceded avg ${prof.last10.goalsConcededAvg}, form ${prof.last5.formString}`,
      });
    }

    const upcoming = dataset.matches
      .filter((m) => m.status === 'scheduled' || m.status === 'live')
      .slice(0, 30);
    for (const m of upcoming) {
      corpus.push({
        id: `match:${m.id}`,
        kind: 'match',
        title: `${m.homeTeamName} vs ${m.awayTeamName}`,
        subtitle: `${m.leagueId} · ${m.kickoffIso.slice(0, 10)}`,
        leagueId: m.leagueId,
        text: `Football match ${m.homeTeamName} hosting ${m.awayTeamName} in ${m.leagueId} at ${m.venue ?? 'stadium'}, kickoff ${m.kickoffIso}`,
      });
    }

    const output = await semanticSearchFootball(query, corpus, 8);
    res.json(output);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Semantic matching failed';
    res.status(502).json({ error: message });
  }
});

app.post('/api/ai/research', async (req, res) => {
  try {
    const homeTeam = typeof req.body?.homeTeam === 'string' ? req.body.homeTeam.trim() : '';
    const awayTeam = typeof req.body?.awayTeam === 'string' ? req.body.awayTeam.trim() : '';
    const leagueName = typeof req.body?.leagueName === 'string' ? req.body.leagueName.trim() : 'Football';
    const language = req.body?.language === 'ar' ? 'ar' : 'en';
    let leagueId = typeof req.body?.leagueId === 'string' ? req.body.leagueId.trim() : undefined;
    let externalId = typeof req.body?.externalId === 'string' ? req.body.externalId.trim() : undefined;

    if (!homeTeam || !awayTeam) {
      return res.status(400).json({ error: 'homeTeam and awayTeam are required.' });
    }

    if (!leagueId || !externalId) {
      try {
        const dataset = await ensureDataset();
        const hLow = homeTeam.toLowerCase();
        const aLow = awayTeam.toLowerCase();
        const matched = dataset.matches.find(
          (m) =>
            m.homeTeamName.toLowerCase() === hLow &&
            m.awayTeamName.toLowerCase() === aLow &&
            (!leagueId || m.leagueId === leagueId),
        );
        if (matched) {
          leagueId = matched.leagueId;
          externalId = matched.externalId;
        }
      } catch {
        // Proceed without cached dataset match IDs
      }
    }

    const report = await runMatchIntelligenceResearch({
      homeTeam,
      awayTeam,
      leagueName,
      leagueId,
      externalId,
      language,
    });
    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Match intelligence research failed';
    res.status(502).json({ error: message });
  }
});

app.get('/api/export/:format', async (req, res) => {
  try {
    const format = req.params.format;
    const dataset = await ensureDataset();
    const completed = dataset.matches.filter((m) => m.status === 'completed');
    const suite = evaluateModelSuite(completed, activeChampionParams);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', 'attachment; filename="football-intelligence-export.json"');
      return res.send(
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            championModel: activeChampionParams,
            modelReports: suite.reports,
            matches: dataset.matches,
            evaluationHistory: suite.championHistory,
          },
          null,
          2,
        ),
      );
    }

    if (format === 'csv') {
      const headers = [
        'matchId',
        'leagueId',
        'kickoffIso',
        'homeTeam',
        'awayTeam',
        'homeScore',
        'awayScore',
        'predictedOutcome',
        'actualOutcome',
        'homeWinProb',
        'drawProb',
        'awayWinProb',
        'logLoss',
        'brierScore',
        'modelVersion',
      ];
      const escapeCsv = (val: unknown) => {
        const s = String(val ?? '');
        return /[,"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const rows = suite.championHistory.map((r) =>
        [
          r.matchId,
          r.leagueId,
          r.kickoffIso,
          r.homeTeamName,
          r.awayTeamName,
          r.homeScore,
          r.awayScore,
          r.predictedOutcome,
          r.actualOutcome,
          r.homeWinProb,
          r.drawProb,
          r.awayWinProb,
          r.logLoss,
          r.brierScore,
          r.modelVersion,
        ]
          .map(escapeCsv)
          .join(','),
      );
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="football-intelligence-evaluations.csv"');
      return res.send([headers.join(','), ...rows].join('\n'));
    }

    res.status(400).json({ error: 'Supported export formats: json, csv' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Export failed';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const port = Number(process.env.PORT || 3000);
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Football Intelligence server listening on port ${port}`);
  });
}

startServer();
