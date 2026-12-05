import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeterministicEspnBriefing,
  extractEspnBriefingFromSummaryJson,
  rankCorpusLexically,
  type SemanticCorpusItem,
} from './geminiService.ts';

test('extractEspnBriefingFromSummaryJson extracts formations, starters, last5, venue, and links cleanly', () => {
  const sample = {
    gameInfo: {
      venue: {
        fullName: 'Stadio Diego Armando Maradona',
        address: { city: 'Napoli', country: 'Italy' },
      },
    },
    rosters: [
      {
        team: { displayName: 'Napoli' },
        formation: '4-3-3',
        roster: [
          { starter: true, athlete: { displayName: 'Scott McTominay' } },
          { starter: false, athlete: { displayName: 'Bench Player' } },
        ],
      },
    ],
    lastFiveGames: [
      {
        team: { displayName: 'Napoli' },
        events: [{ opponent: { displayName: 'Torino' }, score: '1-0', gameResult: 'W' }],
      },
    ],
    news: {
      articles: [
        {
          headline: 'Serie A preview note',
          links: { web: { href: 'https://www.espn.com/soccer/story/_/id/123/preview' } },
        },
      ],
    },
  };

  const extracted = extractEspnBriefingFromSummaryJson(sample, 'ita.1', '401874788');
  assert.equal(extracted.venueName, 'Stadio Diego Armando Maradona');
  assert.equal(extracted.rosters.length, 1);
  assert.equal(extracted.rosters[0].formation, '4-3-3');
  assert.deepEqual(extracted.rosters[0].starters, ['Scott McTominay']);
  assert.equal(extracted.lastFiveGames[0].recentMatches[0].result, 'W');
  assert.equal(extracted.articles.length, 1);

  const arBrief = buildDeterministicEspnBriefing(
    {
      homeTeam: 'Napoli',
      awayTeam: 'Lecce',
      leagueName: 'الدوري الإيطالي',
      leagueId: 'ita.1',
      externalId: '401874788',
      language: 'ar',
    },
    extracted,
  );
  assert.ok(arBrief.summary.includes('4-3-3'));
  assert.ok(arBrief.summary.includes('Scott McTominay'));
  assert.ok(arBrief.summary.includes('غير منشورة') || arBrief.summary.includes('لا تتوفر قائمة إصابات'));
  assert.equal(arBrief.citations[0].uri, 'https://www.espn.com/soccer/match/_/gameId/401874788');
});

test('rankCorpusLexically ranks matching football teams by keyword relevance', () => {
  const corpus: SemanticCorpusItem[] = [
    {
      id: 'team:1',
      kind: 'team',
      title: 'Arsenal',
      subtitle: 'Rank #1',
      leagueId: 'eng.1',
      text: 'Arsenal strong home attack goals scored high',
    },
    {
      id: 'team:2',
      kind: 'team',
      title: 'Lecce',
      subtitle: 'Rank #19',
      leagueId: 'ita.1',
      text: 'Lecce defensive struggle low scoring',
    },
  ];

  const ranked = rankCorpusLexically('strong home attack', corpus, 2);
  assert.equal(ranked[0].id, 'team:1');
  assert.ok(ranked[0].similarity > ranked[1].similarity);
});
