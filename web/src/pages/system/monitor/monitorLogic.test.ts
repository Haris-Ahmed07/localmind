import { describe, expect, it } from 'vitest';
import type { QueueSnapshot } from '../../../lib/harnessApi.js';
import { expiry, memoryTone, percentOf, queueRows, statusTone, temperatureTone } from './monitorLogic.js';

describe('percentOf', () => {
  it('rounds and clamps', () => {
    expect(percentOf(6144, 8192)).toBe(75);
    expect(percentOf(9000, 8192)).toBe(100);
  });
  it('returns null for missing data', () => {
    expect(percentOf(null, 8192)).toBeNull();
    expect(percentOf(100, 0)).toBeNull();
  });
});

describe('tones', () => {
  it('flags high memory', () => {
    expect(memoryTone(50)).toBe('normal');
    expect(memoryTone(90)).toBe('warn');
    expect(memoryTone(97)).toBe('danger');
    expect(memoryTone(null)).toBe('normal');
  });
  it('flags high temperature', () => {
    expect(temperatureTone(70)).toBe('normal');
    expect(temperatureTone(82)).toBe('warn');
    expect(temperatureTone(91)).toBe('danger');
  });
  it('colors a status code', () => {
    expect(statusTone(200)).toBe('success');
    expect(statusTone(404)).toBe('warning');
    expect(statusTone(503)).toBe('danger');
  });
});

describe('expiry', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  it('describes the time left', () => {
    expect(expiry('2026-01-01T00:00:30Z', now)).toBe('in 30s');
    expect(expiry('2026-01-01T00:10:00Z', now)).toBe('in 10 min');
    expect(expiry('2025-12-31T23:59:00Z', now)).toBe('expiring');
    expect(expiry('2400-01-01T00:00:00Z', now)).toBe('never');
    expect(expiry(undefined, now)).toBe('-');
  });
});

describe('queueRows', () => {
  it('puts running entries first', () => {
    const queue: QueueSnapshot = {
      maxConcurrent: 1,
      maxQueue: 8,
      currentModel: null,
      running: [{ id: 1, priority: 'normal', model: 'a', path: '/api/chat', ageMs: 10 }],
      waiting: [{ id: 2, priority: 'background', model: null, path: '/api/chat', ageMs: 5 }],
    };
    expect(queueRows(queue).map((row) => `${row.id}:${row.state}`)).toEqual(['1:running', '2:waiting']);
  });
});
