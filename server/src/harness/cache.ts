import { createHash } from 'node:crypto';
import { isPlainObject, type JsonObject } from '../presets.js';

export const CACHEABLE_PATHS = new Set(['/api/chat', '/api/generate', '/v1/chat/completions', '/v1/completions']);

/** Same body, any key order, gives the same string. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (isPlainObject(value)) {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function cacheKey(path: string, body: JsonObject): string {
  return createHash('sha256').update(`${path}\n${stableStringify(body)}`).digest('hex');
}

/** Only a request that gives the same answer each time may be cached: temperature 0 or a fixed seed. */
export function isDeterministic(body: JsonObject): boolean {
  const options = isPlainObject(body.options) ? body.options : {};
  const seed = options.seed ?? body.seed;
  return options.temperature === 0 || body.temperature === 0 || (typeof seed === 'number' && Number.isFinite(seed));
}

export interface CachedResponse {
  status: number;
  contentType: string;
  /** Only the headers in REPLAYED_HEADERS. */
  headers: Record<string, string>;
  chunks: Buffer[];
}

/** Response headers that a cache hit replays. */
export const REPLAYED_HEADERS = ['x-routed-model', 'x-think-notice'] as const;

function hasErrorKey(value: unknown): boolean {
  return isPlainObject(value) && 'error' in value;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** True when the body ended cleanly and holds no error: done:true (NDJSON), [DONE] (SSE) or one complete JSON object. */
export function isCompleteBody(contentType: string, chunks: readonly Buffer[]): boolean {
  const text = Buffer.concat(chunks).toString('utf8');
  if (contentType.includes('text/event-stream')) {
    const payloads = text.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trim());
    return payloads.at(-1) === '[DONE]' && !payloads.some((payload) => hasErrorKey(parseJson(payload)));
  }
  if (contentType.includes('ndjson')) {
    const lines = text.split('\n').filter((line) => line.trim() !== '').map(parseJson);
    const last = lines.at(-1);
    return lines.length > 0 && !lines.some(hasErrorKey) && isPlainObject(last) && last.done === true;
  }
  const body = parseJson(text);
  return isPlainObject(body) && !hasErrorKey(body);
}

interface Entry {
  value: CachedResponse;
  bytes: number;
  expiresAt: number;
}

export interface CacheLimits {
  maxEntries: number;
  maxBytes: number;
  ttlS: number;
}

export class ResponseCache {
  private readonly entries = new Map<string, Entry>();
  private totalBytes = 0;
  hits = 0;
  misses = 0;

  constructor(
    private readonly limits: () => CacheLimits,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): CachedResponse | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.delete(key);
      return null;
    }
    // Re-insert to mark it as the most recently used.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: CachedResponse): void {
    const { maxEntries, maxBytes, ttlS } = this.limits();
    const bytes = value.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (bytes > maxBytes) return;
    this.delete(key);
    this.entries.set(key, { value, bytes, expiresAt: this.now() + ttlS * 1000 });
    this.totalBytes += bytes;
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= maxEntries && this.totalBytes <= maxBytes) break;
      this.delete(oldest);
    }
  }

  clear(): number {
    const count = this.entries.size;
    this.entries.clear();
    this.totalBytes = 0;
    return count;
  }

  stats(): { entries: number; bytes: number; hits: number; misses: number } {
    return { entries: this.entries.size, bytes: this.totalBytes, hits: this.hits, misses: this.misses };
  }

  private delete(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.totalBytes -= entry.bytes;
    this.entries.delete(key);
  }
}
