export interface UsageStats {
  evalCount: number | null;
  promptEvalCount: number | null;
  tokensPerSecond: number | null;
}

export interface LogEntry extends UsageStats {
  id: number;
  time: string;
  ip: string;
  method: string;
  path: string;
  model: string | null;
  status: number;
  durationMs: number;
  /** Milliseconds in the request queue. */
  queueWaitMs?: number;
  /** True when a think field was removed because the model cannot think. */
  thinkIgnored?: boolean;
  /** Names of agent tools used. Never their content. */
  tools?: string[];
  /** True when router/auto chose the model. */
  routed?: boolean;
  /** True when the response cache answered. */
  cacheHit?: boolean;
}

export const EMPTY_STATS: UsageStats = { evalCount: null, promptEvalCount: null, tokensPerSecond: null };

const NANOSECONDS_PER_SECOND = 1e9;

function asCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the final native object (eval_count...) or an OpenAI object (usage...). */
export function extractStats(payload: unknown): UsageStats {
  if (!isRecord(payload)) return EMPTY_STATS;
  const usage = isRecord(payload.usage) ? payload.usage : null;
  const evalCount = asCount(payload.eval_count) ?? asCount(usage?.completion_tokens);
  const promptEvalCount = asCount(payload.prompt_eval_count) ?? asCount(usage?.prompt_tokens);
  const evalDuration = asCount(payload.eval_duration);
  const tokensPerSecond =
    evalCount !== null && evalDuration !== null && evalDuration > 0
      ? Math.round((evalCount / (evalDuration / NANOSECONDS_PER_SECOND)) * 100) / 100
      : null;
  return { evalCount, promptEvalCount, tokensPerSecond };
}

export type BodyFormat = 'ndjson' | 'json' | 'other';

export function bodyFormat(contentType: string | null): BodyFormat {
  if (!contentType) return 'other';
  if (contentType.includes('ndjson')) return 'ndjson';
  if (contentType.includes('application/json')) return 'json';
  return 'other';
}

const MAX_COLLECTED_CHARS = 8 * 1024 * 1024;

/** Collects the part of a response body that holds the stats: the last NDJSON line, or the whole JSON body. */
export class StatsCollector {
  private lastLine = '';
  private current = '';
  private overflow = false;

  constructor(private readonly format: BodyFormat) {}

  push(chunk: string): void {
    if (this.format === 'other' || this.overflow) return;
    if (this.format === 'json') {
      this.current += chunk;
      if (this.current.length > MAX_COLLECTED_CHARS) this.overflow = true;
      return;
    }
    const lines = (this.current + chunk).split('\n');
    this.current = lines.pop() ?? '';
    for (const line of lines) if (line.trim() !== '') this.lastLine = line;
    if (this.current.length > MAX_COLLECTED_CHARS) this.overflow = true;
  }

  result(): UsageStats {
    if (this.overflow) return EMPTY_STATS;
    const text = this.format === 'json' ? this.current : this.current.trim() !== '' ? this.current : this.lastLine;
    if (text.trim() === '') return EMPTY_STATS;
    try {
      return extractStats(JSON.parse(text));
    } catch {
      return EMPTY_STATS;
    }
  }
}

const LOG_CAPACITY = 500;

export class RequestLog {
  private entries: LogEntry[] = [];
  private nextId = 1;
  private listeners: Array<(entry: LogEntry) => void> = [];

  constructor(private readonly capacity = LOG_CAPACITY) {}

  /** Calls the listener for every new entry. The usage store uses it. */
  subscribe(listener: (entry: LogEntry) => void): void {
    this.listeners.push(listener);
  }

  add(entry: Omit<LogEntry, 'id'>): void {
    const stored = { id: this.nextId++, ...entry };
    this.entries.push(stored);
    if (this.entries.length > this.capacity) this.entries.shift();
    for (const listener of this.listeners) {
      try {
        listener(stored);
      } catch (error) {
        console.warn(`Request log listener failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  /** Newest first. */
  latest(limit: number): LogEntry[] {
    if (limit <= 0) return [];
    return this.entries.slice(-limit).reverse();
  }
}
