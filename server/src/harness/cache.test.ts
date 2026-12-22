import { describe, expect, it } from 'vitest';
import { cacheKey, isCompleteBody, isDeterministic, ResponseCache, type CachedResponse } from './cache.js';

const entry = (text: string): CachedResponse => ({ status: 200, contentType: 'application/json', headers: {}, chunks: [Buffer.from(text)] });

describe('cache key and determinism', () => {
  it('ignores key order and separates paths', () => {
    expect(cacheKey('/api/chat', { a: 1, b: { c: 2, d: 3 } })).toBe(cacheKey('/api/chat', { b: { d: 3, c: 2 }, a: 1 }));
    expect(cacheKey('/api/chat', { a: 1 })).not.toBe(cacheKey('/api/generate', { a: 1 }));
    expect(cacheKey('/api/chat', { a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts temperature 0 or a seed only', () => {
    expect(isDeterministic({ options: { temperature: 0 } })).toBe(true);
    expect(isDeterministic({ temperature: 0 })).toBe(true);
    expect(isDeterministic({ options: { seed: 7 } })).toBe(true);
    expect(isDeterministic({ seed: 7 })).toBe(true);
    expect(isDeterministic({ options: { temperature: 0.7 } })).toBe(false);
    expect(isDeterministic({})).toBe(false);
  });
});

describe('ResponseCache', () => {
  const limits = { maxEntries: 2, maxBytes: 100, ttlS: 10 };

  it('evicts the least recently used entry', () => {
    const cache = new ResponseCache(() => limits);
    cache.set('a', entry('1'));
    cache.set('b', entry('2'));
    cache.get('a');
    cache.set('c', entry('3'));
    expect(cache.get('b')).toBeNull();
    expect(cache.get('a')).not.toBeNull();
  });

  it('expires by TTL and respects the size limit', () => {
    let time = 0;
    const cache = new ResponseCache(() => limits, () => time);
    cache.set('a', entry('1'));
    time = 11_000;
    expect(cache.get('a')).toBeNull();
    cache.set('big', entry('x'.repeat(101)));
    expect(cache.stats().entries).toBe(0);
  });

  it('clears all entries', () => {
    const cache = new ResponseCache(() => limits);
    cache.set('a', entry('1'));
    expect(cache.clear()).toBe(1);
    expect(cache.stats().bytes).toBe(0);
  });
});

describe('isCompleteBody', () => {
  const body = (text: string): Buffer[] => [Buffer.from(text)];

  it('accepts a complete JSON object, a finished NDJSON stream and a finished SSE stream', () => {
    expect(isCompleteBody('application/json', body('{"done":true}'))).toBe(true);
    expect(isCompleteBody('application/x-ndjson', body('{"a":1}\n{"done":true}\n'))).toBe(true);
    expect(isCompleteBody('text/event-stream', body('data: {"a":1}\n\ndata: [DONE]\n\n'))).toBe(true);
  });

  it('rejects error bodies and streams that stopped early', () => {
    expect(isCompleteBody('application/json', body('{"error":"x"}'))).toBe(false);
    expect(isCompleteBody('application/json', body('{"done":'))).toBe(false);
    expect(isCompleteBody('application/x-ndjson', body('{"a":1}\n{"done":false}\n'))).toBe(false);
    expect(isCompleteBody('application/x-ndjson', body('{"error":"x"}\n{"done":true}\n'))).toBe(false);
    expect(isCompleteBody('text/event-stream', body('data: {"a":1}\n\n'))).toBe(false);
    expect(isCompleteBody('text/event-stream', body('data: {"error":{}}\n\ndata: [DONE]\n\n'))).toBe(false);
  });
});
