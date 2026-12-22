import type { Embedder } from '../../knowledge/embed.js';
import { cosine } from '../../knowledge/vectors.js';
import { bm25Scores, tokenize, type Chunk } from './bm25.js';

export interface RankedChunk extends Chunk {
  score: number;
}

const EMBED_BATCH_LIMIT = 120;

async function embeddingScores(question: string, chunks: Chunk[], embed: Embedder): Promise<number[] | null> {
  if (chunks.length > EMBED_BATCH_LIMIT) return null;
  try {
    const vectors = await embed(chunks.map((c) => c.text));
    const query = (await embed([question]))[0];
    return query === undefined || vectors.length !== chunks.length ? null : vectors.map((v) => cosine(query, v));
  } catch {
    return null; // No embedding model or Ollama is down. BM25 still works.
  }
}

/** Ranks the chunks against the question. Embeddings when a model works, else BM25. */
export async function rankChunks(question: string, chunks: Chunk[], embed: Embedder | null): Promise<{ ranked: RankedChunk[]; method: 'embeddings' | 'bm25' }> {
  const semantic = embed === null ? null : await embeddingScores(question, chunks, embed);
  const scores = semantic ?? bm25Scores(question, chunks.map((c) => c.text));
  const ranked = chunks.map((chunk, i) => ({ ...chunk, score: scores[i] ?? 0 })).sort((a, b) => b.score - a.score);
  return { ranked, method: semantic === null ? 'bm25' : 'embeddings' };
}

/** Two to four search queries for one question. The model may give its own. */
export function buildQueries(question: string, given: string[] = []): string[] {
  const own = given.map((q) => q.trim()).filter((q) => q !== '');
  if (own.length >= 2) return [...new Set(own)].slice(0, 4);
  const full = question.trim().slice(0, 200);
  const terms = [...new Set(tokenize(question))].slice(0, 8).join(' ');
  return [...new Set([...own, full, terms, `${terms} explained`])].filter((q) => q !== '').slice(0, 3);
}
