import { dayKey, type UsageRecord } from './record.js';

const GROUP_BY = ['day', 'model', 'device', 'endpoint'] as const;
export type GroupBy = (typeof GROUP_BY)[number];

export interface UsageRow {
  key: string;
  requests: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** Weighted by output tokens. Null when no request had a speed. */
  avgTokensPerSecond: number | null;
  cacheHits: number;
  errors: number;
  /** Only for groupBy=day: total tokens of each model on that day. */
  byModel?: Record<string, number>;
}

export interface UsageTotals {
  requests: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgTokensPerSecond: number | null;
  busiestModel: string | null;
}

export interface UsageReport {
  groupBy: GroupBy;
  rows: UsageRow[];
  totals: UsageTotals;
}

const NO_MODEL = '(none)';
const HTTP_ERROR_FROM = 400;
const ROUND = 100;

export function isGroupBy(value: unknown): value is GroupBy {
  return typeof value === 'string' && (GROUP_BY as readonly string[]).includes(value);
}

interface Sums {
  requests: number;
  promptTokens: number;
  outputTokens: number;
  cacheHits: number;
  errors: number;
  speedWeighted: number;
  speedWeight: number;
}

const emptySums = (): Sums => ({ requests: 0, promptTokens: 0, outputTokens: 0, cacheHits: 0, errors: 0, speedWeighted: 0, speedWeight: 0 });

/** A cache hit replays old numbers. It counts as a request but adds no tokens and no speed. */
function add(sums: Sums, record: UsageRecord): void {
  sums.requests += 1;
  if (record.status >= HTTP_ERROR_FROM) sums.errors += 1;
  if (record.cacheHit) {
    sums.cacheHits += 1;
    return;
  }
  sums.promptTokens += record.promptTokens ?? 0;
  sums.outputTokens += record.outputTokens ?? 0;
  if (record.tokensPerSecond !== null && (record.outputTokens ?? 0) > 0) {
    sums.speedWeighted += record.tokensPerSecond * (record.outputTokens ?? 0);
    sums.speedWeight += record.outputTokens ?? 0;
  }
}

const speedOf = (sums: Sums): number | null => (sums.speedWeight > 0 ? Math.round((sums.speedWeighted / sums.speedWeight) * ROUND) / ROUND : null);

function keyOf(record: UsageRecord, groupBy: GroupBy, deviceName: (ip: string) => string): string {
  switch (groupBy) {
    case 'day': return dayKey(new Date(record.time));
    case 'model': return record.model ?? NO_MODEL;
    case 'device': return deviceName(record.ip);
    case 'endpoint': return record.endpoint;
  }
}

/** deviceName gives the current label of an IP, so a new name also covers old requests. */
export function aggregate(records: readonly UsageRecord[], groupBy: GroupBy, deviceName: (ip: string) => string): UsageReport {
  const groups = new Map<string, Sums>();
  const dayModels = new Map<string, Record<string, number>>();
  const models = new Map<string, Sums>();
  const all = emptySums();
  for (const record of records) {
    const key = keyOf(record, groupBy, deviceName);
    const sums = groups.get(key) ?? emptySums();
    add(sums, record);
    groups.set(key, sums);
    add(all, record);
    const model = record.model ?? NO_MODEL;
    const modelSums = models.get(model) ?? emptySums();
    add(modelSums, record);
    models.set(model, modelSums);
    if (groupBy === 'day' && !record.cacheHit) {
      const byModel = dayModels.get(key) ?? {};
      byModel[model] = (byModel[model] ?? 0) + (record.promptTokens ?? 0) + (record.outputTokens ?? 0);
      dayModels.set(key, byModel);
    }
  }
  const rows = [...groups].map(([key, sums]): UsageRow => ({
    key,
    requests: sums.requests,
    promptTokens: sums.promptTokens,
    outputTokens: sums.outputTokens,
    totalTokens: sums.promptTokens + sums.outputTokens,
    avgTokensPerSecond: speedOf(sums),
    cacheHits: sums.cacheHits,
    errors: sums.errors,
    ...(groupBy === 'day' && { byModel: dayModels.get(key) ?? {} }),
  }));
  rows.sort(groupBy === 'day' ? (a, b) => a.key.localeCompare(b.key) : (a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests || a.key.localeCompare(b.key));
  const busiest = [...models].sort(([, a], [, b]) => b.requests - a.requests || b.outputTokens + b.promptTokens - (a.outputTokens + a.promptTokens))[0];
  return {
    groupBy,
    rows,
    totals: {
      requests: all.requests,
      promptTokens: all.promptTokens,
      outputTokens: all.outputTokens,
      totalTokens: all.promptTokens + all.outputTokens,
      avgTokensPerSecond: speedOf(all),
      busiestModel: busiest?.[0] ?? null,
    },
  };
}
