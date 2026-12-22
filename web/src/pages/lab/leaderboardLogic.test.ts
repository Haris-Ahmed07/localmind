import { describe, expect, it } from 'vitest';
import type { ModelRecord } from '../../lib/testStore.js';
import { bestValues, isBest, metricOf, suiteCount } from './leaderboardLogic.js';

const record = (model: string, genTps: number | null, ttftMs: number | null, iq?: number): ModelRecord => ({
  model,
  date: '2026-01-01T00:00:00Z',
  speed: { genTps, ttftMs, promptTps: null, loadMs: null },
  ...(iq !== undefined && { iq: { score: iq, items: [] } }),
});

describe('bestValues', () => {
  it('takes the highest speed and the lowest time to first token', () => {
    const best = bestValues([record('a', 40, 300), record('b', 55, 120)]);
    expect(best.genTps).toBe(55);
    expect(best.ttftMs).toBe(120);
  });

  it('highlights nothing when only one model has a value', () => {
    const best = bestValues([record('a', 40, 300, 80), record('b', 55, 120)]);
    expect(best.iq).toBeNull();
    expect(best.code).toBeNull();
  });

  it('skips empty values', () => {
    expect(bestValues([record('a', null, null), record('b', 10, 5)]).genTps).toBeNull();
  });
});

describe('helpers', () => {
  it('reads a metric', () => {
    expect(metricOf(record('a', 40, 300, 75), 'iq')).toBe(75);
    expect(metricOf(record('a', 40, 300), 'code')).toBeNull();
  });

  it('compares a value with the best', () => {
    expect(isBest(5, 5)).toBe(true);
    expect(isBest(4, 5)).toBe(false);
    expect(isBest(null, 5)).toBe(false);
    expect(isBest(5, null)).toBe(false);
  });

  it('counts the selected suites', () => {
    expect(suiteCount({ speed: true, iq: false, code: true })).toBe(2);
  });
});
