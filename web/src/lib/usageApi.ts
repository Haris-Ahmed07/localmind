import { apiFetch, apiJson, jsonInit } from './api.js';

// These types mirror server/src/usage/aggregate.ts and router.ts.
export type GroupBy = 'day' | 'model' | 'device' | 'endpoint';

export interface UsageRow {
  key: string;
  requests: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgTokensPerSecond: number | null;
  cacheHits: number;
  errors: number;
  byModel?: Record<string, number>;
}

export interface UsageTotals {
  requests: number;
  totalTokens: number;
  avgTokensPerSecond: number | null;
  busiestModel: string | null;
}

export interface UsageReport {
  from: string;
  to: string;
  groupBy: GroupBy;
  rows: UsageRow[];
  totals: UsageTotals;
}

export interface ModelDiskRow {
  name: string;
  sizeBytes: number;
  modifiedAt: string | null;
  lastUsed: string | null;
  totalTokens: number;
  requests: number;
}

export interface DevicesResponse {
  names: Record<string, string>;
  seen: string[];
}

export const RANGE_OPTIONS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];

const pad = (value: number): string => String(value).padStart(2, '0');

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The last N local days, today included. */
export function rangeFor(days: number, now: Date = new Date()): { from: string; to: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1));
  return { from: dayKey(start), to: dayKey(now) };
}

/** Every day from..to. A day without requests still shows on the chart, with no bar. */
export function daysBetween(from: string, to: string): string[] {
  const [fy = 0, fm = 1, fd = 1] = from.split('-').map(Number);
  const days: string[] = [];
  for (let offset = 0; offset < 4000; offset += 1) {
    const key = dayKey(new Date(fy, fm - 1, fd + offset));
    days.push(key);
    if (key >= to) break;
  }
  return days;
}

export function formatTokens(value: number): string {
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(1)}k`;
  return String(Math.round(value));
}

const OTHER_LABEL = 'Other';
const MAX_SERIES = 8;

export interface StackedDay {
  day: string;
  total: number;
  /** Tokens per series, in the order of StackedData.series. */
  parts: number[];
}

export interface StackedData {
  series: string[];
  days: StackedDay[];
  maxTotal: number;
}

/**
 * The biggest 8 models by tokens keep their own color, sorted by name so a color follows its model.
 * The rest fold into "Other". A ninth hue is never made up.
 */
export function stackByModel(rows: readonly UsageRow[], from: string, to: string): StackedData {
  const totals = new Map<string, number>();
  for (const row of rows) for (const [model, tokens] of Object.entries(row.byModel ?? {})) totals.set(model, (totals.get(model) ?? 0) + tokens);
  const ranked = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([model]) => model);
  const named = ranked.slice(0, ranked.length > MAX_SERIES ? MAX_SERIES - 1 : MAX_SERIES).sort((a, b) => a.localeCompare(b));
  const series = ranked.length > MAX_SERIES ? [...named, OTHER_LABEL] : named;
  const byDay = new Map(rows.map((row) => [row.key, row.byModel ?? {}]));
  const days = daysBetween(from, to).map((day): StackedDay => {
    const models = byDay.get(day) ?? {};
    const parts = series.map((name) => (name === OTHER_LABEL
      ? Object.entries(models).filter(([model]) => !named.includes(model)).reduce((sum, [, tokens]) => sum + tokens, 0)
      : (models[name] ?? 0)));
    return { day, parts, total: parts.reduce((sum, part) => sum + part, 0) };
  });
  return { series, days, maxTotal: Math.max(0, ...days.map((day) => day.total)) };
}

/** A short "nice" top for the axis: 1, 2, 5 times a power of ten. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 5, 10].find((candidate) => candidate * power >= value) ?? 10;
  return step * power;
}

export function lastUsedLabel(iso: string | null, now: Date = new Date()): string {
  if (iso === null) return 'never';
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export const loadUsage = (groupBy: GroupBy, from: string, to: string, signal?: AbortSignal): Promise<UsageReport> =>
  apiJson<UsageReport>(`/admin/usage?groupBy=${groupBy}&from=${from}&to=${to}`, undefined, signal);
export const loadModelsDisk = (signal?: AbortSignal): Promise<{ models: ModelDiskRow[] }> => apiJson('/admin/usage/models-disk', undefined, signal);
export const loadDevices = (signal?: AbortSignal): Promise<DevicesResponse> => apiJson('/admin/usage/devices', undefined, signal);
export async function saveDeviceName(ip: string, name: string): Promise<void> {
  await apiFetch(`/admin/usage/devices/${encodeURIComponent(ip)}`, jsonInit('PUT', { name }));
}
