import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LogEntry } from '../requestLog.js';
import { aggregate } from './aggregate.js';
import { backendOf, dayKey, isUsageEntry, parseDay, type UsageRecord } from './record.js';
import { modelDiskRows, parseRange } from './router.js';
import { UsageStore } from './store.js';

const at = (day: number, hour = 12): string => new Date(2026, 11, day, hour).toISOString();

function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    id: 1, time: at(4), ip: '10.0.0.2', method: 'POST', path: '/api/chat', model: 'qwen3:4b', status: 200, durationMs: 1000,
    evalCount: 20, promptEvalCount: 10, tokensPerSecond: 10, queueWaitMs: 5, ...overrides,
  };
}

function record(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    time: at(4), model: 'qwen3:4b', backend: 'ollama', endpoint: '/api/chat', ip: '10.0.0.2', device: '10.0.0.2',
    promptTokens: 10, outputTokens: 20, durationMs: 1000, tokensPerSecond: 10, queueWaitMs: 0, status: 200, cacheHit: false, ...overrides,
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'usage-'));
});

describe('what counts as usage', () => {
  it('records generation and embedding calls, not management calls', () => {
    expect(isUsageEntry({ method: 'POST', path: '/api/chat' })).toBe(true);
    expect(isUsageEntry({ method: 'POST', path: '/v1/embeddings' })).toBe(true);
    expect(isUsageEntry({ method: 'POST', path: '/agent/v1/chat/completions' })).toBe(true);
    expect(isUsageEntry({ method: 'POST', path: '/api/pull' })).toBe(false);
    expect(isUsageEntry({ method: 'DELETE', path: '/api/delete' })).toBe(false);
  });

  it('names the backend', () => {
    expect(backendOf({ path: '/api/chat', model: 'qwen3:4b' })).toBe('ollama');
    expect(backendOf({ path: '/api/chat', model: 'turbo/big' })).toBe('turbo');
    expect(backendOf({ path: '/api/chat', model: 'qwen3:4b', routed: true })).toBe('router');
    expect(backendOf({ path: '/agent/api/chat', model: 'qwen3:4b', routed: true })).toBe('agent');
  });
});

describe('aggregation', () => {
  const records = [
    record({ time: at(3), model: 'a', outputTokens: 100, promptTokens: 0, tokensPerSecond: 10, ip: '10.0.0.2' }),
    record({ time: at(4, 1), model: 'b', outputTokens: 300, promptTokens: 100, tokensPerSecond: 30, ip: '10.0.0.3' }),
    record({ time: at(4, 20), model: 'b', outputTokens: 100, promptTokens: 0, tokensPerSecond: 10, ip: '10.0.0.3', status: 500 }),
    record({ time: at(4, 21), model: 'b', outputTokens: 9999, promptTokens: 9999, tokensPerSecond: 99, cacheHit: true }),
  ];
  const label = (ip: string): string => (ip === '10.0.0.3' ? 'Phone' : ip);

  it('groups by day, with tokens per model, in date order', () => {
    const { rows } = aggregate(records, 'day', label);
    expect(rows.map((row) => row.key)).toEqual([dayKey(new Date(2026, 11, 3)), dayKey(new Date(2026, 11, 4))]);
    expect(rows[1]).toMatchObject({ requests: 3, totalTokens: 500, cacheHits: 1, errors: 1, byModel: { b: 500 } });
  });

  it('weights the speed by output tokens and ignores cache hits', () => {
    const { rows } = aggregate(records, 'model', label);
    const b = rows.find((row) => row.key === 'b');
    expect(b?.avgTokensPerSecond).toBe(25); // (30 * 300 + 10 * 100) / 400
    expect(b?.totalTokens).toBe(500);
  });

  it('groups by device with the current names, and by endpoint', () => {
    expect(aggregate(records, 'device', label).rows.map((row) => row.key)).toEqual(['Phone', '10.0.0.2']);
    expect(aggregate(records, 'endpoint', label).rows).toHaveLength(1);
  });

  it('totals and busiest model', () => {
    const { totals } = aggregate(records, 'day', label);
    expect(totals).toMatchObject({ requests: 4, totalTokens: 600, outputTokens: 500, promptTokens: 100, busiestModel: 'b' });
    expect(totals.avgTokensPerSecond).toBe(22); // (10 * 100 + 30 * 300 + 10 * 100) / 500
  });

  it('handles no data', () => {
    expect(aggregate([], 'model', label)).toEqual({ groupBy: 'model', rows: [], totals: { requests: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0, avgTokensPerSecond: null, busiestModel: null } });
  });
});

describe('UsageStore', () => {
  it('writes one file per day and reads the days back', async () => {
    const store = new UsageStore(dir, 365);
    store.record(entry({ time: at(3) }));
    store.record(entry({ time: at(4) }));
    store.record(entry({ time: at(4, 13), path: '/api/pull' }));
    await store.flush();
    const file = path.join(dir, `${dayKey(new Date(2026, 11, 4))}.json`);
    expect(JSON.parse(readFileSync(file, 'utf8')).records).toHaveLength(1);
    const again = new UsageStore(dir, 365);
    expect(await again.range('2026-12-03', '2026-12-04')).toHaveLength(2);
    expect(await again.range('2026-12-04', '2026-12-04')).toHaveLength(1);
  });

  it('appends to a day file that exists already', async () => {
    const first = new UsageStore(dir, 365);
    first.record(entry());
    await first.flush();
    const second = new UsageStore(dir, 365);
    second.record(entry());
    await second.flush();
    expect(await new UsageStore(dir, 365).range('2026-12-04', '2026-12-04')).toHaveLength(2);
  });

  it('never stores prompt content', async () => {
    const store = new UsageStore(dir, 365);
    store.record({ ...entry(), prompt: 'secret words', messages: [{ content: 'secret words' }] } as LogEntry);
    await store.flush();
    expect(readFileSync(path.join(dir, `${dayKey(new Date(2026, 11, 4))}.json`), 'utf8')).not.toContain('secret');
  });

  it('keeps a damaged day file and does not crash', async () => {
    const file = path.join(dir, '2026-12-04.json');
    writeFileSync(file, '{ broken');
    const store = new UsageStore(dir, 365);
    store.record(entry());
    expect(await store.range('2026-12-04', '2026-12-04')).toHaveLength(1);
  });

  it('deletes day files older than the retention', async () => {
    const store = new UsageStore(dir, 30);
    for (const day of ['2026-10-01', '2026-11-03', '2026-11-04', '2026-12-04']) writeFileSync(path.join(dir, `${day}.json`), `{"date":"${day}","records":[]}`);
    writeFileSync(path.join(dir, 'devices.json'), '{}');
    const removed = await store.prune(new Date(2026, 11, 4));
    expect(removed).toEqual(['2026-10-01', '2026-11-03']);
    expect(await store.storedDays()).toEqual(['2026-11-04', '2026-12-04']);
    expect(existsSync(path.join(dir, 'devices.json'))).toBe(true);
  });

  it('rejects a bad range', async () => {
    const store = new UsageStore(dir, 365);
    await expect(store.range('2026-12-05', '2026-12-04')).rejects.toThrow(/before|after/);
    await expect(store.range('x', '2026-12-04')).rejects.toThrow(/dates/);
    await expect(store.range('1990-01-01', '2026-12-04')).rejects.toThrow(/at most/);
  });
});

describe('device labels', () => {
  it('uses the name of the IP, else the IP itself', async () => {
    const store = new UsageStore(dir, 365);
    expect(store.labelFor('10.0.0.2')).toBe('10.0.0.2');
    await store.setDevice('10.0.0.2', '  Living room phone ');
    expect(store.labelFor('10.0.0.2')).toBe('Living room phone');
    store.record(entry());
    await store.flush();
    expect((await store.range('2026-12-04', '2026-12-04'))[0]?.device).toBe('Living room phone');
  });

  it('keeps the names after a restart, and an empty name removes one', async () => {
    await new UsageStore(dir, 365).setDevice('10.0.0.2', 'Phone');
    const store = new UsageStore(dir, 365);
    expect(store.devices()).toEqual({ '10.0.0.2': 'Phone' });
    await store.setDevice('10.0.0.2', '');
    expect(new UsageStore(dir, 365).devices()).toEqual({});
  });

  it('validates the IP and the name', async () => {
    const store = new UsageStore(dir, 365);
    await expect(store.setDevice('../x', 'a')).rejects.toThrow(/IP/);
    await expect(store.setDevice('10.0.0.2', 'x'.repeat(41))).rejects.toThrow(/at most/);
    await expect(store.setDevice('10.0.0.2', 'a\nb')).rejects.toThrow(/control/);
    await expect(store.setDevice('10.0.0.2', 5)).rejects.toThrow(/string/);
  });
});

describe('range and disk helpers', () => {
  it('reads real days only', () => {
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('2026-12-04')).toEqual(new Date(2026, 11, 4));
    expect(parseDay('26-12-04')).toBeNull();
  });

  it('defaults to the last 30 days', () => {
    expect(parseRange({}, new Date(2026, 11, 4))).toEqual({ from: '2026-11-05', to: '2026-12-04' });
    expect(parseRange({ from: '2026-12-01', to: '2026-12-02' }, new Date())).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(() => parseRange({ to: 'x' }, new Date())).toThrow(/to must/);
    expect(() => parseRange({ from: ['a'] }, new Date())).toThrow(/single/);
  });

  it('joins the installed models with their last use (latest tag matches the bare name)', () => {
    const tags = { models: [{ name: 'qwen3:4b', size: 2.5e9, modified_at: 'x' }, { name: 'llama3:latest', size: 4e9 }, { name: 'unused:1b', size: 1e9 }] };
    const rows = modelDiskRows(tags, [
      record({ model: 'qwen3:4b', time: at(2) }), record({ model: 'qwen3:4b', time: at(4) }),
      record({ model: 'llama3', time: at(3), promptTokens: 1, outputTokens: 2 }), record({ model: 'gone:1b' }),
      record({ model: 'unused:1b', status: 502 }),
    ]);
    expect(rows[0]).toMatchObject({ name: 'qwen3:4b', sizeBytes: 2.5e9, lastUsed: at(4), totalTokens: 60, requests: 2 });
    expect(rows[1]).toMatchObject({ name: 'llama3:latest', lastUsed: at(3), totalTokens: 3 });
    expect(rows[2]).toMatchObject({ name: 'unused:1b', lastUsed: null, requests: 0 });
    expect(modelDiskRows(null, [])).toEqual([]);
  });
});
