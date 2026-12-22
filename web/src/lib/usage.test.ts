import { describe, expect, it } from 'vitest';
import { daysBetween, lastUsedLabel, niceMax, rangeFor, stackByModel, type UsageRow } from './usageApi.js';
import { checkPullName, repoOf } from './hf.js';

const row = (key: string, byModel: Record<string, number>): UsageRow => ({
  key, requests: 1, promptTokens: 0, outputTokens: 0, totalTokens: 0, avgTokensPerSecond: null, cacheHits: 0, errors: 0, byModel,
});

describe('ranges', () => {
  it('counts back from today, today included', () => {
    expect(rangeFor(7, new Date(2026, 11, 4))).toEqual({ from: '2026-11-28', to: '2026-12-04' });
    expect(rangeFor(1, new Date(2026, 0, 1))).toEqual({ from: '2026-01-01', to: '2026-01-01' });
  });

  it('lists every day, across a month change', () => {
    expect(daysBetween('2026-11-29', '2026-12-02')).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });
});

describe('stackByModel', () => {
  it('orders series by name and fills empty days', () => {
    const data = stackByModel([row('2026-12-03', { b: 5, a: 10 }), row('2026-12-04', { b: 1 })], '2026-12-02', '2026-12-04');
    expect(data.series).toEqual(['a', 'b']);
    expect(data.days.map((day) => day.parts)).toEqual([[0, 0], [10, 5], [0, 1]]);
    expect(data.maxTotal).toBe(15);
  });

  it('folds models after the eighth into Other', () => {
    const models = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`m${i}`, 100 - i]));
    const data = stackByModel([row('2026-12-04', models)], '2026-12-04', '2026-12-04');
    expect(data.series).toHaveLength(8);
    expect(data.series.at(-1)).toBe('Other');
    expect(data.days[0]?.total).toBe(Object.values(models).reduce((a, b) => a + b, 0));
  });
});

describe('labels', () => {
  it('rounds the axis top up', () => {
    expect([niceMax(0), niceMax(7), niceMax(130), niceMax(4200)]).toEqual([1, 10, 200, 5000]);
  });

  it('says when a model was last used', () => {
    const now = new Date('2026-12-04T12:00:00Z');
    expect(lastUsedLabel(null, now)).toBe('never');
    expect(lastUsedLabel('2026-12-04T01:00:00Z', now)).toBe('today');
    expect(lastUsedLabel('2026-12-03T01:00:00Z', now)).toBe('yesterday');
    expect(lastUsedLabel('2026-11-24T12:00:00Z', now)).toBe('10 days ago');
  });
});

describe('checkPullName', () => {
  it('leaves Ollama names alone and normalizes Hugging Face names', () => {
    expect(checkPullName('qwen3:8b')).toEqual({ kind: 'plain' });
    expect(checkPullName('https://huggingface.co/unsloth/Qwen3-4B-GGUF')).toEqual({ kind: 'hf', name: 'hf.co/unsloth/Qwen3-4B-GGUF' });
    expect(checkPullName('huggingface.co/a/b:IQ4_XS')).toEqual({ kind: 'hf', name: 'hf.co/a/b:IQ4_XS' });
  });

  it('rejects a bad Hugging Face name', () => {
    for (const bad of ['hf.co/user', 'hf.co/a/b/c', 'https://huggingface.co/a/b/tree/main', 'hf.co/a/b:Q4 K']) {
      expect(checkPullName(bad).kind).toBe('invalid');
    }
  });

  it('reads the repo', () => {
    expect(repoOf('hf.co/a/b:Q4')).toBe('a/b');
    expect(repoOf('qwen3:8b')).toBeNull();
  });
});
