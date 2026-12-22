import { ollamaGet } from '../ollama.js';
import { isPlainObject } from '../presets.js';
import type { RequestQueue } from './queue.js';

const CHECK_INTERVAL_MS = 30_000;
const KEEP_FOREVER = -1;
const PRELOAD_TIMEOUT_MS = 300_000;

export interface PinDeps {
  ollamaUrl: string;
  queue: RequestQueue;
  pinnedModel: () => string;
}

/** Keeps one chosen model loaded (keep_alive -1). It reloads the model after another model pushed it out, when the server is idle. */
export class PinManager {
  private timer: NodeJS.Timeout | null = null;
  private checking = false;

  constructor(private readonly deps: PinDeps) {}

  start(): void {
    void this.check();
    this.timer = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Loads the pinned model when it is not loaded and nothing runs. Returns true when it started a load. */
  async check(): Promise<boolean> {
    const model = this.deps.pinnedModel();
    if (model === '' || this.checking || !this.deps.queue.isIdle()) return false;
    this.checking = true;
    try {
      const ps = await ollamaGet(this.deps.ollamaUrl, '/api/ps');
      if (!ps) return false;
      const loaded = (Array.isArray(ps.models) ? ps.models : []).some((m) => isPlainObject(m) && (m.name === model || m.model === model));
      if (loaded) return false;
      const slot = await this.deps.queue.acquire({ priority: 'background', model, path: 'pin/preload' });
      try {
        // An empty prompt only loads the model.
        await fetch(`${this.deps.ollamaUrl}/api/generate`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model, prompt: '', keep_alive: KEEP_FOREVER, stream: false }),
          signal: AbortSignal.timeout(PRELOAD_TIMEOUT_MS),
        });
      } finally {
        slot.release();
      }
      return true;
    } catch (error) {
      console.warn(`Cannot preload the pinned model "${model}":`, error instanceof Error ? error.message : error);
      return false;
    } finally {
      this.checking = false;
    }
  }
}
