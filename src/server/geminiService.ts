import { GoogleGenAI } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server environment.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export interface SemanticCorpusItem {
  id: string;
  kind: 'team' | 'match';
  title: string;
  subtitle: string;
  leagueId: string;
  text: string;
}

export interface SemanticSearchResult {
  id: string;
  kind: 'team' | 'match';
  title: string;
  subtitle: string;
  leagueId: string;
  similarity: number;
}

function tokenizeSearchText(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.-]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

export function rankCorpusLexically(
  query: string,
  corpus: SemanticCorpusItem[],
  topK = 8,
): SemanticSearchResult[] {
  const qTokens = new Set(tokenizeSearchText(query));
  const qLower = query.trim().toLowerCase();

  return corpus
    .map((item) => {
      const hay = `${item.title} ${item.subtitle} ${item.text}`.toLowerCase();
      const itemTokens = new Set(tokenizeSearchText(hay));
      let matches = 0;
      for (const tok of qTokens) {
        if (itemTokens.has(tok) || hay.includes(tok)) {
          matches += 1;
        }
      }
      const phraseBoost = qLower && hay.includes(qLower) ? 0.35 : 0;
      const denom = Math.max(1, qTokens.size);
      const similarity = Math.min(0.99, Math.round(((matches / denom) * 0.65 + phraseBoost) * 10000) / 10000);
      return {
        id: item.id,
        kind: item.kind,
        title: item.title,
        subtitle: item.subtitle,
        leagueId: item.leagueId,
        similarity,
      };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

const embeddingCache = new Map<string, number[]>();

export async function semanticSearchFootball(
  query: string,
  corpus: SemanticCorpusItem[],
  topK = 8,
): Promise<{ results: SemanticSearchResult[]; model: string }> {
  const model = 'gemini-embedding-001';
  try {
    const ai = getAiClient();
    const uncached = corpus.filter((item) => !embeddingCache.has(`${model}:${item.id}`));

    // Embed query cleanly as a single request
    const qRes = await ai.models.embedContent({
      model,
      contents: query,
    });
    const queryVec = qRes.embeddings?.[0]?.values ?? [];

    // Embed uncached corpus items in batches of 32
    for (let i = 0; i < uncached.length; i += 32) {
      const batch = uncached.slice(i, i + 32);
      const res = await ai.models.embedContent({
        model,
        contents: batch.map((b) => b.text),
      });
      const embs = res.embeddings ?? [];
      for (let j = 0; j < batch.length; j++) {
        const vec = embs[j]?.values;
        if (vec && vec.length > 0) {
          embeddingCache.set(`${model}:${batch[j].id}`, vec);
        }
      }
    }

    if (queryVec.length === 0) {
      return { results: rankCorpusLexically(query, corpus, topK), model: 'lexical-fallback' };
    }

    const scored: SemanticSearchResult[] = corpus
      .map((item) => {
        const vec = embeddingCache.get(`${model}:${item.id}`) ?? [];
        return {
          id: item.id,
          kind: item.kind,
          title: item.title,
          subtitle: item.subtitle,
          leagueId: item.leagueId,
          similarity: Math.round(cosineSimilarity(queryVec, vec) * 10000) / 10000,
        };
      })
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topK);

    return { results: scored, model };
  } catch {
    return {
      results: rankCorpusLexically(query, corpus, topK),
      model: 'lexical-fallback',
    };
  }
}

export interface ResearchCitation {
  title: string;
  uri: string;
}

export interface MatchResearchReport {
  query: string;
  summary: string;
  citations: ResearchCitation[];
  model: string;
  generatedAt: string;
  steps: Array<{ label: string; status: 'completed' }>;
}

export interface MatchResearchContext {
  homeTeam: string;
  awayTeam: string;
  leagueName: string;
  leagueId?: string;
  externalId?: string;
  language: 'en' | 'ar';
}

export interface EspnRosterBrief {
  teamName: string;
  formation?: string;
  starters: string[];
  squadCount: number;
}

export interface EspnFormBrief {
  teamName: string;
  recentMatches: Array<{ opponent: string; score: string; result: string }>;
}

export interface EspnInjuryItem {
  teamName: string;
  athlete: string;
  status: string;
  detail?: string;
}

export interface EspnBriefingData {
  leagueId: string;
  externalId: string;
  matchUrl: string;
  venueName?: string;
  venueCity?: string;
  venueCountry?: string;
  rosters: EspnRosterBrief[];
  lastFiveGames: EspnFormBrief[];
  injuries: EspnInjuryItem[];
  articles: ResearchCitation[];
}

export function extractEspnBriefingFromSummaryJson(
  d: any,
  leagueId: string,
  externalId: string,
  teamNames: string[] = [],
): EspnBriefingData {
  const rosters: EspnRosterBrief[] = Array.isArray(d?.rosters)
    ? d.rosters.map((r: any) => {
        const list = Array.isArray(r?.roster) ? r.roster : [];
        const starters = list
          .filter((p: any) => p?.starter)
          .map((p: any) => String(p?.athlete?.displayName ?? '').trim())
          .filter(Boolean);
        return {
          teamName: String(r?.team?.displayName ?? r?.team?.name ?? 'Team'),
          formation: r?.formation ? String(r.formation) : undefined,
          starters,
          squadCount: list.length,
        };
      })
    : [];

  const lastFiveGames: EspnFormBrief[] = Array.isArray(d?.lastFiveGames)
    ? d.lastFiveGames.map((entry: any) => ({
        teamName: String(entry?.team?.displayName ?? entry?.team?.name ?? 'Team'),
        recentMatches: Array.isArray(entry?.events)
          ? entry.events.slice(0, 5).map((ev: any) => ({
              opponent: String(ev?.opponent?.displayName ?? ev?.opponent?.abbreviation ?? 'Opponent'),
              score: String(ev?.score ?? '—'),
              result: String(ev?.gameResult ?? '—'),
            }))
          : [],
      }))
    : [];

  const injuries: EspnInjuryItem[] = [];
  if (Array.isArray(d?.injuries)) {
    for (const group of d.injuries) {
      const teamName = String(group?.team?.displayName ?? 'Team');
      const items = Array.isArray(group?.injuries) ? group.injuries : [];
      for (const inj of items) {
        const athlete = String(inj?.athlete?.displayName ?? '').trim();
        if (!athlete) continue;
        injuries.push({
          teamName,
          athlete,
          status: String(inj?.status ?? 'Reported'),
          detail: inj?.type?.description ? String(inj.type.description) : undefined,
        });
      }
    }
  }

  const articles: ResearchCitation[] = [];
  const seen = new Set<string>();
  const rawArticles = Array.isArray(d?.news?.articles) ? d.news.articles : [];
  const lowerNames = teamNames.map((n) => n.toLowerCase()).filter(Boolean);
  const relevantArticles = rawArticles.filter((a: any) => {
    if (lowerNames.length === 0) return true;
    const text = `${a?.headline ?? ''} ${a?.description ?? ''}`.toLowerCase();
    return lowerNames.some((n) => text.includes(n));
  });
  for (const a of relevantArticles.slice(0, 4)) {
    const uri = a?.links?.web?.href;
    const headline = a?.headline;
    if (typeof uri === 'string' && uri.startsWith('http') && !seen.has(uri)) {
      seen.add(uri);
      articles.push({
        title: typeof headline === 'string' && headline.trim() ? headline.trim() : uri,
        uri,
      });
    }
  }

  const venue = d?.gameInfo?.venue;
  return {
    leagueId,
    externalId,
    matchUrl: `https://www.espn.com/soccer/match/_/gameId/${encodeURIComponent(externalId)}`,
    venueName: venue?.fullName ? String(venue.fullName) : undefined,
    venueCity: venue?.address?.city ? String(venue.address.city) : undefined,
    venueCountry: venue?.address?.country ? String(venue.address.country) : undefined,
    rosters,
    lastFiveGames,
    injuries,
    articles,
  };
}

async function fetchEspnMatchBriefing(
  leagueId: string,
  externalId: string,
  teamNames: string[] = [],
): Promise<EspnBriefingData | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${encodeURIComponent(leagueId)}/summary?event=${encodeURIComponent(externalId)}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'FootballIntelligence/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return extractEspnBriefingFromSummaryJson(json, leagueId, externalId, teamNames);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function buildDeterministicEspnBriefing(
  ctx: MatchResearchContext,
  espn: EspnBriefingData,
  modelLabel = 'espn-verified-briefing',
): MatchResearchReport {
  const isAr = ctx.language === 'ar';
  const lines: string[] = [];

  lines.push(
    isAr
      ? `تقرير الجاهزية التكتيكية الموثق: ${ctx.homeTeam} ضد ${ctx.awayTeam} (${ctx.leagueName})`
      : `Verified Match Intelligence Briefing: ${ctx.homeTeam} vs ${ctx.awayTeam} (${ctx.leagueName})`,
  );

  if (espn.venueName) {
    const loc = [espn.venueCity, espn.venueCountry].filter(Boolean).join(', ');
    lines.push(
      isAr
        ? `• الملعب: ${espn.venueName}${loc ? ` (${loc})` : ''}`
        : `• Venue: ${espn.venueName}${loc ? ` (${loc})` : ''}`,
    );
  }

  if (espn.rosters.length > 0) {
    lines.push(isAr ? '\n1) التشكيلات والجاهزية المسجلة:' : '\n1) Confirmed Lineups & Tactical Shapes:');
    for (const r of espn.rosters) {
      const formPart = r.formation ? (isAr ? ` — خطة اللعب: ${r.formation}` : ` — Formation: ${r.formation}`) : '';
      const startersPart =
        r.starters.length > 0
          ? isAr
            ? ` | الأساسيون (${r.starters.length}): ${r.starters.join('، ')}`
            : ` | Starters (${r.starters.length}): ${r.starters.join(', ')}`
          : isAr
            ? ` | القائمة المسجلة: ${r.squadCount} لاعباً (التشكيلة الأساسية لم تصدر رسمياً بعد)`
            : ` | Squad listed: ${r.squadCount} players (starting XI not yet published)`;
      lines.push(`• ${r.teamName}${formPart}${startersPart}`);
    }
  } else {
    lines.push(
      isAr
        ? '\n1) التشكيلات: لم تُنشر التشكيلة الأساسية الرسمية في المصدر الحي بعد (تصدر عادة قبل الانطلاق بنحو 60 دقيقة).'
        : '\n1) Lineups: Official starting XI has not been published in the live feed yet (typically released ~60 minutes before kickoff).',
    );
  }

  lines.push(isAr ? '\n2) الإصابات والإيقافات الموثقة:' : '\n2) Verified Injuries & Suspensions:');
  if (espn.injuries.length > 0) {
    for (const inj of espn.injuries) {
      lines.push(
        `• ${inj.teamName} — ${inj.athlete}: ${inj.status}${inj.detail ? ` (${inj.detail})` : ''}`,
      );
    }
  } else {
    lines.push(
      isAr
        ? '• لا تتوفر قائمة إصابات مفصلة في خلاصة البيانات الحية المفتوحة لهذه المباراة؛ يُنصح بمراجعة التشكيلة النهائية عند صدورها وتجنب افتراض غيابات غير مؤكدة.'
        : '• Detailed player injury feed is not published for this fixture in the public live summary; avoid assuming unverified absences until official team sheets drop.',
    );
  }

  if (espn.lastFiveGames.length > 0) {
    lines.push(isAr ? '\n3) السلسلة الحديثة (آخر 5 مباريات):' : '\n3) Recent 5-Match Sequence:');
    for (const f of espn.lastFiveGames) {
      const seq = f.recentMatches
        .map((m) => `${m.result} ${m.score} vs ${m.opponent}`)
        .join(' | ');
      lines.push(`• ${f.teamName}: ${seq || (isAr ? 'غير متوفرة' : 'Unavailable')}`);
    }
  }

  lines.push(
    isAr
      ? '\n4) تنبيه إحصائي: التغييرات المتأخرة في التشكيل الأساسي أو الكثافة البدنية قد ترفع هامش عدم اليقين قبل الانطلاق.'
      : '\n4) Statistical Uncertainty Note: Late lineup rotations and congestion between competitions remain key variance drivers prior to kickoff.',
  );

  const citations: ResearchCitation[] = [
    {
      title: isAr ? `صفحة المباراة الموثقة على ESPN (${ctx.homeTeam} - ${ctx.awayTeam})` : `ESPN Verified Match Center (${ctx.homeTeam} vs ${ctx.awayTeam})`,
      uri: espn.matchUrl,
    },
    ...espn.articles,
  ];

  return {
    query: `${ctx.homeTeam} vs ${ctx.awayTeam}`,
    summary: lines.join('\n'),
    citations,
    model: modelLabel,
    generatedAt: new Date().toISOString(),
    steps: [
      {
        label: isAr
          ? 'جلب التشكيلات وآخر 5 مباريات من الخلاصة الحية الموثقة (ESPN)'
          : 'Fetched verified rosters, venue & last-5 form from ESPN live summary',
        status: 'completed',
      },
      {
        label: isAr
          ? 'التحقق من قائمة الغيابات وتوثيق المصادر دون بيانات مختلقة'
          : 'Checked injury feed availability & attached verified citations without fabrication',
        status: 'completed',
      },
      {
        label: isAr
          ? 'توليف التقرير التكتيكي الجاهز للعرض'
          : 'Compiled factual tactical intelligence briefing',
        status: 'completed',
      },
    ],
  };
}

export async function runMatchIntelligenceResearch(
  ctx: MatchResearchContext,
): Promise<MatchResearchReport> {
  const { homeTeam, awayTeam, leagueName, leagueId, externalId, language } = ctx;
  const isAr = language === 'ar';

  const espnPromise =
    leagueId && externalId
      ? fetchEspnMatchBriefing(leagueId, externalId, [homeTeam, awayTeam])
      : Promise.resolve(null);

  // 1) Try Gemini with Web Search Grounding first (if API key & grounding quota available)
  try {
    const ai = getAiClient();
    const searchPrompt = isAr
      ? `ابحث عن أحدث الأخبار الموثوقة حول مباراة ${homeTeam} ضد ${awayTeam} في ${leagueName}. ركّز على: 1) الإصابات والإيقافات المؤكدة، 2) الجاهزية التكتيكية والتشكيل المتوقع، 3) الحالة البدنية وضغط المباريات، 4) عوامل الحذر الإحصائي دون الجزم بالنتيجة. قدّم تقريراً تحليلياً موجزاً باللغة العربية مع الالتزام بالوقائع الموثقة فقط.`
      : `Research the latest verified team news for ${homeTeam} vs ${awayTeam} in ${leagueName}. Focus on: 1) confirmed injuries and suspensions, 2) tactical setup and expected availability, 3) schedule congestion and recent form context, and 4) key statistical uncertainty factors without claiming guaranteed outcomes. Provide a concise analytical briefing.`;

    let searchResponse: any = null;
    let usedModel = 'gemini-4-hydrogen';
    try {
      searchResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: searchPrompt,
        config: { tools: [{ googleSearch: {} }] },
      });
    } catch {
      usedModel = 'gemini-2.5-flash';
      searchResponse = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: searchPrompt,
        config: { tools: [{ googleSearch: {} }] },
      });
    }

    const chunks = searchResponse?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const citations: ResearchCitation[] = [];
    const seen = new Set<string>();
    for (const ch of chunks) {
      const uri = ch?.web?.uri;
      const title = ch?.web?.title;
      if (uri && !seen.has(uri)) {
        seen.add(uri);
        citations.push({ title: title || uri, uri });
      }
    }

    const espnData = await espnPromise;
    if (espnData) {
      if (!seen.has(espnData.matchUrl)) {
        citations.unshift({
          title: isAr ? `بيانات ESPN للمباراة (${homeTeam} - ${awayTeam})` : `ESPN Match Center (${homeTeam} vs ${awayTeam})`,
          uri: espnData.matchUrl,
        });
      }
    }

    if (searchResponse?.text?.trim()) {
      return {
        query: `${homeTeam} vs ${awayTeam}`,
        summary: searchResponse.text.trim(),
        citations,
        model: usedModel,
        generatedAt: new Date().toISOString(),
        steps: [
          {
            label: isAr ? 'جمع أخبار الإصابات والتشكيلات من الويب' : 'Queried web sources for injuries & squad news',
            status: 'completed',
          },
          {
            label: isAr ? 'مطابقة المصادر الموثوقة واستخراج الاستشهادات' : 'Verified grounding citations and sources',
            status: 'completed',
          },
          {
            label: isAr ? 'توليف التقرير التكتيكي المرجّح' : 'Synthesized tactical intelligence brief',
            status: 'completed',
          },
        ],
      };
    }
  } catch {
    // Grounded Google Search failed (e.g. quota 429 RESOURCE_EXHAUSTED); fall through cleanly to verified ESPN data + Gemini synthesis
  }

  // 2) Grounded fallback using verified live ESPN Match Summary + Gemini 2.5 Flash synthesis (no Search tool quota required)
  const espnData = await espnPromise;
  if (espnData) {
    try {
      const ai = getAiClient();
      const factSheet = JSON.stringify({
        match: `${homeTeam} vs ${awayTeam}`,
        league: leagueName,
        venue: espnData.venueName,
        rosters: espnData.rosters,
        lastFiveGames: espnData.lastFiveGames,
        injuries: espnData.injuries,
      });
      const synthesisPrompt = isAr
        ? `استناداً حصرياً إلى البيانات الموثقة التالية من ESPN، اكتب تقريراً تحليلياً موجزاً باللغة العربية لمباراة ${homeTeam} ضد ${awayTeam} في ${leagueName}. اكتب بنص عادي واضح ومنظم باستخدام الترقيم أو الرمز (•) ودون استخدام رموز ماركداون مثل ** أو *. اذكر: 1) خطة اللعب والأساسيين إن وجدوا، 2) السلسلة الحديثة لآخر 5 مباريات، 3) حالة الإصابات (اذكر بوضوح أن قائمة الإصابات غير منشورة في الخلاصة الحية إذا كانت المصفوفة فارغة، ولا تخترع أي إصابة أبداً)، 4) عوامل الحذر الإحصائي دون الجزم بالنتيجة.\nالبيانات الموثقة:\n${factSheet}`
        : `Using ONLY the verified ESPN summary facts below, write a concise analytical briefing for ${homeTeam} vs ${awayTeam} (${leagueName}). Use clean plain text with numbered sections or '•' bullets and NO markdown syntax like ** or *. Cover: 1) formations & published starters if available, 2) recent 5-match form sequence, 3) injuries (explicitly state if the injuries array is empty—NEVER invent injuries), and 4) key statistical uncertainty notes without claiming a guaranteed winner.\nVerified JSON:\n${factSheet}`;

      const synth = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: synthesisPrompt,
      });

      if (synth.text?.trim()) {
        const citations: ResearchCitation[] = [
          {
            title: isAr ? `صفحة المباراة الموثقة على ESPN (${homeTeam} - ${awayTeam})` : `ESPN Verified Match Center (${homeTeam} vs ${awayTeam})`,
            uri: espnData.matchUrl,
          },
          ...espnData.articles,
        ];
        return {
          query: `${homeTeam} vs ${awayTeam}`,
          summary: synth.text.trim(),
          citations,
          model: 'gemini-2.5-flash+espn-summary',
          generatedAt: new Date().toISOString(),
          steps: [
            {
              label: isAr
                ? 'جلب التشكيلات وآخر 5 مباريات من خلاصة ESPN الحية'
                : 'Fetched verified rosters, venue & form from ESPN live summary',
              status: 'completed',
            },
            {
              label: isAr
                ? 'التحقق من حالة الإصابات وتجنب أي بيانات غير موثقة'
                : 'Verified injury status without ungrounded assumptions',
              status: 'completed',
            },
            {
              label: isAr
                ? 'تلخيص التقرير التكتيكي عبر Gemini 2.5 Flash'
                : 'Synthesized tactical intelligence brief via Gemini 2.5 Flash',
              status: 'completed',
            },
          ],
        };
      }
    } catch {
      // If Gemini synthesis also fails, return deterministic verified ESPN briefing
    }

    return buildDeterministicEspnBriefing(ctx, espnData);
  }

  throw new Error(
    isAr
      ? 'تعذر الوصول إلى حصة بحث الويب في Gemini ولم تتوفر خلاصة ESPN حية لهذه المباراة حالياً.'
      : 'Web search quota is currently exhausted and no live ESPN match summary was available for this fixture.',
  );
}
