export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let index = 0; index < a.length; index++) {
    const x = a[index] as number;
    const y = b[index] as number;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

export interface Scored<T> {
  item: T;
  score: number;
}

/** Flat search: scores every item and keeps the best k. Items with another vector size score 0 and are dropped. */
export function topK<T>(items: readonly T[], vectorOf: (item: T) => readonly number[], query: readonly number[], k: number): Array<Scored<T>> {
  return items
    .map((item) => ({ item, score: cosine(vectorOf(item), query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
