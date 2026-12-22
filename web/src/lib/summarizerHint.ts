import type { TagModel } from './types.js';

const EMBEDDING_NAME = /embed|bge|minilm|nomic/i;
/** Models of 4 GB and below often drop facts when they summarize. */
const SMALL_BYTES = 4 * 1024 ** 3;

/**
 * A short tip for the summarizer model. It suggests the largest installed chat model when that is
 * bigger than the one in use. Without a bigger model it says so.
 */
export function summarizerHint(models: readonly TagModel[], current: string, chatDefault: string): string {
  const chat = models.filter((model) => !EMBEDDING_NAME.test(model.name));
  const largest = [...chat].sort((a, b) => b.size - a.size)[0];
  const inUse = chat.find((model) => model.name === (current || chatDefault));
  if (largest && inUse && largest.size > inUse.size && inUse.size <= SMALL_BYTES) {
    return `${inUse.name} is small and can drop facts. ${largest.name} is installed and usually keeps more.`;
  }
  if (largest && !inUse && largest.size > SMALL_BYTES) return `Try ${largest.name}. Bigger models keep more facts.`;
  if (inUse && inUse.size <= SMALL_BYTES) return 'Small models can drop facts. Pull a 7B or bigger model for better summaries. The server adds lost names and numbers back.';
  return 'A 7B or bigger model gives the best summaries.';
}
