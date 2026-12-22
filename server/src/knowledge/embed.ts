import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';

export type Embedder = (texts: string[]) => Promise<number[][]>;

export interface EmbedSettings {
  model: string;
  /** Runs the model on the CPU, so the chat model keeps the GPU. */
  onCpu: boolean;
}

const BATCH_SIZE = 16;
const TIMEOUT_MS = 120_000;
// The embedding model stays loaded between calls, so a series of uploads does not reload it.
const KEEP_ALIVE = '30m';

/** Ollama embedding models only. Turbo needs --embeddings, which the profiles do not set. */
export function createEmbedder(ollamaUrl: string, settings: () => EmbedSettings): Embedder {
  return async (texts) => {
    const { model: name, onCpu } = settings();
    if (name === '') throw new HttpError(400, 'No embedding model is set. Choose one in the Harness tab (for example embeddinggemma or nomic-embed-text).');
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = texts.slice(start, start + BATCH_SIZE);
      let response: Response;
      try {
        response = await fetch(`${ollamaUrl}/api/embed`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: name, input: batch, keep_alive: KEEP_ALIVE, ...(onCpu && { options: { num_gpu: 0 } }) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new HttpError(502, `Ollama is not reachable at ${ollamaUrl}`);
      }
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || !isPlainObject(data) || !Array.isArray(data.embeddings)) {
        const reason = isPlainObject(data) && typeof data.error === 'string' ? data.error : `HTTP ${response.status}`;
        throw new HttpError(502, `Embedding failed with "${name}": ${reason}`);
      }
      for (const vector of data.embeddings) {
        if (!Array.isArray(vector) || !vector.every((n) => typeof n === 'number')) throw new HttpError(502, 'Ollama sent an unexpected embedding');
        vectors.push(vector as number[]);
      }
    }
    return vectors;
  };
}
