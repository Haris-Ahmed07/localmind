import { describe, expect, it } from 'vitest';
import { usedPercent } from './ModelsDirCard.js';

describe('usedPercent', () => {
  it('returns used share of used plus free', () => {
    expect(usedPercent({ usedBytes: 25, freeBytes: 75 })).toBe(25);
  });
  it('returns null when a value is unknown or the total is zero', () => {
    expect(usedPercent({ usedBytes: null, freeBytes: 5 })).toBeNull();
    expect(usedPercent({ usedBytes: 0, freeBytes: 0 })).toBeNull();
  });
});
