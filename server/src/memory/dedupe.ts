import { cosine } from '../knowledge/vectors.js';
import { normalize, type Memory } from './store.js';

const DUPLICATE_SIMILARITY = 0.9;

/** Same text, or (with embeddings) a vector that is almost the same as an existing memory. */
export function isDuplicate(text: string, vector: number[] | null, existing: Memory[]): boolean {
  const wanted = normalize(text);
  return existing.some((memory) => {
    const known = normalize(memory.text);
    if (known === wanted) return true;
    if (vector && memory.vector) return cosine(vector, memory.vector) >= DUPLICATE_SIMILARITY;
    return known.includes(wanted) || wanted.includes(known);
  });
}

/** Keeps new facts that are not duplicates of stored memories or of each other. */
export function dedupeFacts(facts: Array<{ text: string; vector: number[] | null }>, existing: Memory[]): Array<{ text: string; vector: number[] | null }> {
  const accepted: Array<{ text: string; vector: number[] | null }> = [];
  let pool: Memory[] = existing;
  for (const fact of facts) {
    if (isDuplicate(fact.text, fact.vector, pool)) continue;
    accepted.push(fact);
    pool = [...pool, { id: '', text: fact.text, createdAt: '', updatedAt: '', ...(fact.vector && { vector: fact.vector }) }];
  }
  return accepted;
}
