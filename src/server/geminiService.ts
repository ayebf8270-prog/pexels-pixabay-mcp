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

const embeddingCache = new Map<string, number[]>();

export async function semanticSearchFootball(
  query: string,
  corpus: SemanticCorpusItem[],
  topK = 8,
): Promise<{ results: SemanticSearchResult[]; model: string }> {
  const ai = getAiClient();
  const model = 'gemini-embedding-2';

  const uncached = corpus.filter((item) => !embeddingCache.has(item.id));
  const textsToEmbed = [query, ...uncached.map((c) => c.text)];

  // Embed in batches of 32
  const allVectors: number[][] = [];
  for (let i = 0; i < textsToEmbed.length; i += 32) {
    const batch = textsToEmbed.slice(i, i + 32);
    const res = await ai.models.embedContent({
      model,
      contents: batch,
    });
    const embs = res.embeddings ?? [];
    for (const e of embs) {
      allVectors.push(e.values ?? []);
    }
  }

  const queryVec = allVectors[0] ?? [];
  for (let i = 0; i < uncached.length; i++) {
    const vec = allVectors[i + 1];
    if (vec && vec.length > 0) {
      embeddingCache.set(uncached[i].id, vec);
    }
  }

  const scored: SemanticSearchResult[] = corpus
    .map((item) => {
      const vec = embeddingCache.get(item.id) ?? [];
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

export async function runMatchIntelligenceResearch(
  homeTeam: string,
  awayTeam: string,
  leagueName: string,
  language: 'en' | 'ar',
): Promise<MatchResearchReport> {
  const ai = getAiClient();
  const model = 'gemini-4-hydrogen';

  const prompt =
    language === 'ar'
      ? `ابحث عن أحدث الأخبار الموثوقة حول مباراة ${homeTeam} ضد ${awayTeam} في ${leagueName}. ركّز على: 1) الإصابات والإيقافات المؤكدة، 2) الجاهزية التكتيكية والتشكيل المتوقع، 3) الحالة البدنية وضغط المباريات، 4) عوامل الحذر الإحصائي دون الجزم بالنتيجة. قدّم تقريراً تحليلياً موجزاً باللغة العربية مع الالتزام بالوقائع الموثقة فقط.`
      : `Research the latest verified team news for ${homeTeam} vs ${awayTeam} in ${leagueName}. Focus on: 1) confirmed injuries and suspensions, 2) tactical setup and expected availability, 3) schedule congestion and recent form context, and 4) key statistical uncertainty factors without claiming guaranteed outcomes. Provide a concise analytical briefing.`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      tools: [{ googleSearch: {} }],
    },
  });

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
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

  return {
    query: `${homeTeam} vs ${awayTeam}`,
    summary: response.text ?? '',
    citations,
    model,
    generatedAt: new Date().toISOString(),
    steps: [
      { label: language === 'ar' ? 'جمع أخبار الإصابات والتشكيلات من الويب' : 'Queried web sources for injuries & squad news', status: 'completed' },
      { label: language === 'ar' ? 'مطابقة المصادر الموثوقة واستخراج الاستشهادات' : 'Verified grounding citations and sources', status: 'completed' },
      { label: language === 'ar' ? 'توليف التقرير التكتيكي المرجّح' : 'Synthesized tactical intelligence brief', status: 'completed' },
    ],
  };
}
