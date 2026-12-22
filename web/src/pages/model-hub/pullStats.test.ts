import { describe, expect, it } from 'vitest';
import { etaSeconds, formatDuration, formatSpeed, nextSpeed, type SpeedState } from './pullStats.js';

const MB = 1024 ** 2;

describe('nextSpeed', () => {
  it('starts without a speed and measures on the second sample', () => {
    const first = nextSpeed(null, { key: 'a', completed: 0, at: 0 });
    expect(first.bytesPerSec).toBeNull();
    const second = nextSpeed(first, { key: 'a', completed: 10 * MB, at: 1000 });
    expect(second.bytesPerSec).toBe(10 * MB);
  });

  it('smooths later samples', () => {
    const prev: SpeedState = { key: 'a', completed: 0, at: 0, bytesPerSec: 10 * MB };
    const next = nextSpeed(prev, { key: 'a', completed: 20 * MB, at: 1000 });
    expect(next.bytesPerSec).toBeCloseTo(13 * MB);
  });

  it('skips samples that come too fast', () => {
    const prev: SpeedState = { key: 'a', completed: 0, at: 0, bytesPerSec: 5 };
    expect(nextSpeed(prev, { key: 'a', completed: 1, at: 100 })).toBe(prev);
  });

  it('restarts when the layer changes or the count goes back', () => {
    const prev: SpeedState = { key: 'a', completed: 50, at: 0, bytesPerSec: 5 };
    expect(nextSpeed(prev, { key: 'b', completed: 60, at: 1000 }).bytesPerSec).toBeNull();
    expect(nextSpeed(prev, { key: 'a', completed: 10, at: 1000 }).bytesPerSec).toBeNull();
  });
});

describe('etaSeconds', () => {
  it('divides the rest by the speed', () => {
    expect(etaSeconds(100, 40, 20)).toBe(3);
  });
  it('is null without a usable speed or total', () => {
    expect(etaSeconds(100, 40, null)).toBeNull();
    expect(etaSeconds(100, 40, 0)).toBeNull();
    expect(etaSeconds(0, 0, 5)).toBeNull();
  });
});

describe('formatters', () => {
  it('formats speed', () => {
    expect(formatSpeed(null)).toBe('-');
    expect(formatSpeed(2.5 * MB)).toBe('2.5 MB/s');
    expect(formatSpeed(2048)).toBe('2 KB/s');
  });
  it('formats durations', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(75)).toBe('1m 15s');
    expect(formatDuration(3700)).toBe('1h 1m');
    expect(formatDuration(null)).toBe('-');
  });
});
