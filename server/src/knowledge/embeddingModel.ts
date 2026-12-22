import { ollamaGet, ollamaPost } from '../ollama.js';
import { isPlainObject } from '../presets.js';

// In the order of preference.
const EMBEDDING_NAMES = ['embeddinggemma', 'nomic-embed', 'mxbai-embed', 'bge', 'all-minilm'];
const CHECK_INTERVAL_MS = 60_000;

async function installedModels(ollamaUrl: string): Promise<string[]> {
  const tags = await ollamaGet(ollamaUrl, '/api/tags');
  if (!tags || !Array.isArray(tags.models)) return [];
  return tags.models.flatMap((m: unknown) => (isPlainObject(m) && typeof m.name === 'string' ? [m.name] : []));
}

/** The installed embedding model to use: a known name first, then any model with the "embedding" capability. */
async function pickEmbeddingModel(ollamaUrl: string): Promise<string | null> {
  const models = await installedModels(ollamaUrl);
  for (const part of EMBEDDING_NAMES) {
    const found = models.find((name) => name.toLowerCase().includes(part));
    if (found) return found;
  }
  for (const name of models) {
    const show = await ollamaPost(ollamaUrl, '/api/show', { model: name });
    if (Array.isArray(show?.capabilities) && show.capabilities.includes('embedding')) return name;
  }
  return null;
}

export interface EmbeddingModelDeps {
  ollamaUrl: string;
  current: () => string;
  select: (model: string) => Promise<void>;
  pick?: (ollamaUrl: string) => Promise<string | null>;
  now?: () => number;
}

/**
 * Sets the embedding model when none is set and a fitting one is installed. It looks at most once a minute,
 * so a model that is pulled later is found by the next upload or chat.
 */
export function createEmbeddingModelSelector({ ollamaUrl, current, select, pick = pickEmbeddingModel, now = Date.now }: EmbeddingModelDeps): () => Promise<void> {
  let lastCheck = -Infinity;
  return async () => {
    if (current() !== '' || now() - lastCheck < CHECK_INTERVAL_MS) return;
    lastCheck = now();
    const model = await pick(ollamaUrl);
    if (model === null || current() !== '') return;
    await select(model);
    console.log(`Embedding model selected automatically: ${model}`);
  };
}
