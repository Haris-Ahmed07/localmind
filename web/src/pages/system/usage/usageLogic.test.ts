import { describe, expect, it } from 'vitest';
import type { ModelDiskRow } from '../../../lib/usageApi.js';
import { sortByStale } from './usageLogic.js';

const row = (name: string, lastUsed: string | null, sizeBytes: number): ModelDiskRow => ({ name, lastUsed, sizeBytes, modifiedAt: null, totalTokens: 0, requests: 0 });

describe('sortByStale', () => {
  it('puts never-used models first, then the oldest', () => {
    const sorted = sortByStale([row('new', '2026-03-01', 1), row('never', null, 1), row('old', '2026-01-01', 1)]);
    expect(sorted.map((m) => m.name)).toEqual(['never', 'old', 'new']);
  });

  it('puts the biggest first on a tie', () => {
    expect(sortByStale([row('small', null, 1), row('big', null, 9)]).map((m) => m.name)).toEqual(['big', 'small']);
  });

  it('does not change the input', () => {
    const input = [row('b', null, 1), row('a', '2026-01-01', 1)];
    sortByStale(input);
    expect(input[0]?.name).toBe('b');
  });
});
