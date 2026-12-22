import { describe, expect, it } from 'vitest';
import { extractStats, RequestLog, StatsCollector } from './requestLog.js';

describe('extractStats', () => {
  it('reads native counts and computes tokens per second', () => {
    const stats = extractStats({ eval_count: 50, prompt_eval_count: 12, eval_duration: 2_000_000_000 });
    expect(stats).toEqual({ evalCount: 50, promptEvalCount: 12, tokensPerSecond: 25 });
  });

  it('reads OpenAI usage', () => {
    const stats = extractStats({ usage: { prompt_tokens: 9, completion_tokens: 3 } });
    expect(stats).toEqual({ evalCount: 3, promptEvalCount: 9, tokensPerSecond: null });
  });

  it('returns empty stats for unknown input', () => {
    expect(extractStats(null).evalCount).toBeNull();
    expect(extractStats({ eval_count: 'x' }).evalCount).toBeNull();
  });
});

describe('StatsCollector', () => {
  it('uses the last NDJSON line, also across chunk edges', () => {
    const collector = new StatsCollector('ndjson');
    const last = JSON.stringify({ done: true, eval_count: 4, eval_duration: 1_000_000_000 });
    collector.push('{"response":"a"}\n{"respo');
    collector.push('nse":"b"}\n' + last.slice(0, 10));
    collector.push(last.slice(10) + '\n');
    expect(collector.result().evalCount).toBe(4);
  });

  it('parses a whole JSON body', () => {
    const collector = new StatsCollector('json');
    collector.push('{"usage":{"completion_tokens":');
    collector.push('7,"prompt_tokens":2}}');
    expect(collector.result()).toMatchObject({ evalCount: 7, promptEvalCount: 2 });
  });

  it('ignores other bodies', () => {
    const collector = new StatsCollector('other');
    collector.push('data: {}');
    expect(collector.result().evalCount).toBeNull();
  });
});

describe('RequestLog', () => {
  it('keeps the newest entries within capacity', () => {
    const log = new RequestLog(3);
    for (let i = 0; i < 5; i++) {
      log.add({
        time: '', ip: '', method: 'POST', path: `/${i}`, model: null, status: 200, durationMs: 1,
        evalCount: null, promptEvalCount: null, tokensPerSecond: null,
      });
    }
    expect(log.latest(10).map((e) => e.path)).toEqual(['/4', '/3', '/2']);
    expect(log.latest(1)).toHaveLength(1);
    expect(log.latest(0)).toEqual([]);
  });
});
