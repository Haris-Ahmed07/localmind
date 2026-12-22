import type { ModelRecord } from '../../lib/testStore.js';

export type MetricKey = 'genTps' | 'ttftMs' | 'promptTps' | 'iq' | 'code';

export type BestValues = Record<MetricKey, number | null>;

/** Lower is better only for the time to first token. */
const LOWER_IS_BETTER: ReadonlySet<MetricKey> = new Set<MetricKey>(['ttftMs']);

export function metricOf(record: ModelRecord, key: MetricKey): number | null {
  switch (key) {
    case 'genTps': return record.speed?.genTps ?? null;
    case 'ttftMs': return record.speed?.ttftMs ?? null;
    case 'promptTps': return record.speed?.promptTps ?? null;
    case 'iq': return record.iq?.score ?? null;
    case 'code': return record.code?.score ?? null;
  }
}

const METRICS: readonly MetricKey[] = ['genTps', 'ttftMs', 'promptTps', 'iq', 'code'];

/** The best value of each column. A column with fewer than two values has no best, so nothing is highlighted. */
export function bestValues(records: readonly ModelRecord[]): BestValues {
  const best = { genTps: null, ttftMs: null, promptTps: null, iq: null, code: null } as BestValues;
  for (const key of METRICS) {
    const values = records.map((record) => metricOf(record, key)).filter((value): value is number => value !== null);
    if (values.length < 2) continue;
    best[key] = LOWER_IS_BETTER.has(key) ? Math.min(...values) : Math.max(...values);
  }
  return best;
}

export const isBest = (value: number | null, best: number | null): boolean => value !== null && best !== null && value === best;

/** Counts the tests of a suite selection, for the progress text. */
export function suiteCount(selection: { speed: boolean; iq: boolean; code: boolean }): number {
  return Number(selection.speed) + Number(selection.iq) + Number(selection.code);
}
