import {
  createGeminiClient,
  EMBEDDING_GEMINI_MODEL,
  getGeminiApiConfigStatus,
} from './geminiHealth.ts';
import { listAllChunks, type StoredChunkRow } from './kbDatabase.ts';
import type { KnowledgeSearchResult } from '../types/support.ts';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'do', 'does',
  'for', 'from', 'get', 'have', 'hello', 'help', 'hi', 'how', 'i', 'if', 'in',
  'is', 'it', 'me', 'my', 'of', 'on', 'or', 'our', 'please', 'tell', 'that',
  'the', 'their', 'there', 'this', 'to', 'us', 'want', 'was', 'we', 'what',
  'when', 'where', 'which', 'who', 'will', 'with', 'would', 'you', 'your',
]);

export async function embedTexts(
  texts: string[],
): Promise<Array<number[] | null>> {
  if (texts.length === 0) {
    return [];
  }

  if (getGeminiApiConfigStatus() !== 'configured') {
    return texts.map(() => null);
  }

  let ai;
  try {
    ai = createGeminiClient(8000);
  } catch {
    return texts.map(() => null);
  }

  const results: Array<number[] | null> = [];
  const batchSize = 20;

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize).map((t) => t.slice(0, 6000));
    try {
      const response = await ai.models.embedContent({
        model: EMBEDDING_GEMINI_MODEL,
        contents: batch,
        config: {
          abortSignal: AbortSignal.timeout(8000),
        },
      });

      const embeddings = response.embeddings ?? [];
      for (let j = 0; j < batch.length; j++) {
        const values = embeddings[j]?.values;
        results.push(
          Array.isArray(values) && values.length > 0 ? values : null,
        );
      }
    } catch (err) {
      console.warn('Embedding generation fallback to lexical search:', err);
      for (let j = 0; j < batch.length; j++) {
        results.push(null);
      }
    }
  }

  return results;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function computeCosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function computeLexicalScore(
  queryTokens: string[],
  queryLower: string,
  chunk: StoredChunkRow,
): number {
  if (queryTokens.length === 0) {
    return 0;
  }
  const haystack = `${chunk.sourceTitle} ${chunk.category} ${chunk.content}`.toLowerCase();
  const titleLower = `${chunk.sourceTitle} ${chunk.category}`.toLowerCase();

  let matchedTokens = 0;
  let titleHits = 0;

  for (const token of queryTokens) {
    if (haystack.includes(token)) {
      matchedTokens += 1;
    }
    if (titleLower.includes(token)) {
      titleHits += 1;
    }
  }

  const coverage = matchedTokens / queryTokens.length;
  const titleBonus = (titleHits / queryTokens.length) * 0.25;
  const phraseBonus =
    queryLower.length >= 6 && haystack.includes(queryLower) ? 0.25 : 0;

  return Math.min(1, coverage * 0.7 + titleBonus + phraseBonus);
}

export async function searchKnowledgeBase(
  query: string,
  options?: {
    category?: string;
    topK?: number;
    includeWeakMatches?: boolean;
  },
): Promise<{
  totalIndexedChunks: number;
  results: KnowledgeSearchResult[];
}> {
  const allChunks = listAllChunks();
  const filteredChunks = options?.category
    ? allChunks.filter(
        (c) => c.category.toLowerCase() === options.category!.toLowerCase(),
      )
    : allChunks;

  if (filteredChunks.length === 0) {
    return {
      totalIndexedChunks: allChunks.length,
      results: [],
    };
  }

  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return {
      totalIndexedChunks: allChunks.length,
      results: [],
    };
  }

  const queryTokens = Array.from(new Set(tokenize(trimmedQuery)));
  const queryLower = trimmedQuery.toLowerCase();
  const hasAnyEmbeddings = filteredChunks.some((c) => c.embedding !== null);

  let queryEmbedding: number[] | null = null;
  if (hasAnyEmbeddings) {
    const [embedded] = await embedTexts([trimmedQuery]);
    queryEmbedding = embedded ?? null;
  }

  const scored = filteredChunks.map((chunk) => {
    const lexical = computeLexicalScore(queryTokens, queryLower, chunk);
    const semantic =
      queryEmbedding && chunk.embedding
        ? Math.max(0, computeCosineSimilarity(queryEmbedding, chunk.embedding))
        : null;

    const combinedScore =
      semantic !== null ? semantic * 0.72 + lexical * 0.28 : lexical;

    const passesRelevance = options?.includeWeakMatches
      ? combinedScore >= 0.12
      : semantic !== null
        ? semantic >= 0.48 ||
          (semantic >= 0.36 && lexical >= 0.16) ||
          lexical >= 0.35
        : lexical >= 0.22;

    return {
      chunk,
      score: Number(combinedScore.toFixed(4)),
      passesRelevance,
    };
  });

  const topK = options?.topK ?? 5;
  const matches = scored
    .filter((item) => item.passesRelevance)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map((item) => ({
      chunkId: item.chunk.id,
      sourceType: item.chunk.sourceType,
      sourceId: item.chunk.sourceId,
      sourceTitle: item.chunk.sourceTitle,
      category: item.chunk.category,
      content: item.chunk.content,
      score: item.score,
    }));

  return {
    totalIndexedChunks: allChunks.length,
    results: matches,
  };
}
