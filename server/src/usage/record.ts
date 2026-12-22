import { GENERATION_PATHS } from '../harness/middleware.js';
import type { LogEntry } from '../requestLog.js';
import { TURBO_PREFIX } from '../turbo/args.js';

export type Backend = 'ollama' | 'turbo' | 'router' | 'agent';

/** One request. It holds numbers and names only. Never the prompt or the answer. */
export interface UsageRecord {
  time: string;
  model: string | null;
  backend: Backend;
  endpoint: string;
  ip: string;
  /** The label at the time of the request. Reports use the current device names instead. */
  device: string;
  promptTokens: number | null;
  outputTokens: number | null;
  durationMs: number;
  tokensPerSecond: number | null;
  queueWaitMs: number;
  status: number;
  cacheHit: boolean;
}

const EMBEDDING_PATHS = ['/api/embed', '/api/embeddings', '/v1/embeddings'];
const USAGE_PATHS = new Set([...GENERATION_PATHS, ...EMBEDDING_PATHS]);

/** Pulls, deletes and other management calls are not usage. */
export function isUsageEntry(entry: Pick<LogEntry, 'method' | 'path'>): boolean {
  return entry.method === 'POST' && USAGE_PATHS.has(entry.path);
}

/** Where the work ran. The agent wins, then a turbo alias, then a model picked by router/auto. */
export function backendOf(entry: Pick<LogEntry, 'path' | 'model' | 'routed'>): Backend {
  if (entry.path.startsWith('/agent/')) return 'agent';
  if (entry.model?.startsWith(TURBO_PREFIX)) return 'turbo';
  return entry.routed ? 'router' : 'ollama';
}

export function toUsageRecord(entry: LogEntry, device: string): UsageRecord {
  return {
    time: entry.time,
    model: entry.model,
    backend: backendOf(entry),
    endpoint: entry.path,
    ip: entry.ip,
    device,
    promptTokens: entry.promptEvalCount,
    outputTokens: entry.evalCount,
    durationMs: entry.durationMs,
    tokensPerSecond: entry.tokensPerSecond,
    queueWaitMs: entry.queueWaitMs ?? 0,
    status: entry.status,
    cacheHit: entry.cacheHit === true,
  };
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** The local calendar day, like 2026-12-04. Day files and the day charts use it. */
export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Reads YYYY-MM-DD as a local date. Returns null for a wrong shape or a day that does not exist. */
export function parseDay(raw: string): Date | null {
  const match = DAY_PATTERN.exec(raw);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return dayKey(date) === raw ? date : null;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}
