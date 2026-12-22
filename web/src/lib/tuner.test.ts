import { describe, expect, it } from 'vitest';
import { configToOptions, contextChoices, MAX_RUNS, nextCandidate, pickBest, type TuneResult } from './tuner.js';

const input = { minContext: 8192, modelContext: 40960, blockCount: 36 };

function result(config: TuneResult['config'], genTps: number | null, promptTps = 100, gpuPercent = 100): TuneResult {
  return { config, genTps, promptTps, loadMs: 1000, gpuPercent };
}

describe('pickBest', () => {
  it('picks the fastest generation', () => {
    const best = pickBest([result({ num_ctx: 8192 }, 30), result({ num_ctx: 8192, num_thread: 6 }, 40)]);
    expect(best?.config.num_thread).toBe(6);
  });

  it('uses prompt speed inside the 3% tie band', () => {
    const best = pickBest([result({ num_ctx: 8192 }, 40, 100), result({ num_ctx: 8192, num_batch: 1024 }, 39.2, 300)]);
    expect(best?.config.num_batch).toBe(1024);
  });

  it('ignores failed runs', () => {
    expect(pickBest([{ ...result({ num_ctx: 8192 }, 99), error: 'out of memory' }])).toBeNull();
  });
});

describe('nextCandidate', () => {
  it('starts with the baseline and the chosen minimum context', () => {
    expect(nextCandidate(input, [])).toEqual({ num_ctx: 8192 });
    expect(nextCandidate({ ...input, minContext: 32768, modelContext: 8192 }, [])).toEqual({ num_ctx: 8192 });
  });

  it('tries the next context when the model is fully on the GPU', () => {
    expect(nextCandidate(input, [result({ num_ctx: 8192 }, 30)])).toEqual({ num_ctx: 16384 });
  });

  it('skips the bigger context when layers are on the CPU or the model context is small', () => {
    expect(nextCandidate(input, [result({ num_ctx: 8192 }, 30, 100, 60)])).toEqual({ num_ctx: 8192, num_thread: 6 });
    expect(nextCandidate({ ...input, modelContext: 8192 }, [result({ num_ctx: 8192 }, 30)])).toEqual({ num_ctx: 8192, num_thread: 6 });
  });

  it('builds the next change on the best result and never repeats a config', () => {
    const results = [
      result({ num_ctx: 8192 }, 30, 100, 60),
      result({ num_ctx: 8192, num_thread: 6 }, 35, 100, 60),
      result({ num_ctx: 8192, num_thread: 5 }, 33, 100, 60),
      result({ num_ctx: 8192, num_thread: 12 }, 31, 100, 60),
    ];
    expect(nextCandidate(input, results)).toEqual({ num_ctx: 8192, num_thread: 6, num_batch: 1024 });
  });

  it('tests explicit layer counts around the auto split, capped at block_count + 1', () => {
    const results = [
      result({ num_ctx: 8192 }, 30, 100, 100),
      result({ num_ctx: 16384 }, 20, 100, 100),
      result({ num_ctx: 8192, num_thread: 6 }, 20),
      result({ num_ctx: 8192, num_thread: 5 }, 20),
      result({ num_ctx: 8192, num_thread: 12 }, 20),
      result({ num_ctx: 8192, num_batch: 1024 }, 20),
    ];
    expect(nextCandidate(input, results)).toEqual({ num_ctx: 8192, num_gpu: 34 });
    const more = [...results, result({ num_ctx: 8192, num_gpu: 34 }, 20)];
    expect(nextCandidate(input, more)).toEqual({ num_ctx: 8192, num_gpu: 37 });
  });

  it('stops after the run limit or when the baseline failed', () => {
    const many = Array.from({ length: MAX_RUNS }, (_, i) => result({ num_ctx: 8192, num_thread: i }, 10));
    expect(nextCandidate(input, many)).toBeNull();
    expect(nextCandidate(input, [{ ...result({ num_ctx: 8192 }, null), error: 'x' }])).toBeNull();
  });
});

describe('helpers', () => {
  it('caps context choices at the model context', () => {
    expect(contextChoices(10000)).toEqual([4096, 8192]);
    expect(contextChoices(null)).toEqual([4096, 8192, 16384, 32768]);
  });

  it('saves only non-default keys', () => {
    expect(configToOptions({ num_ctx: 8192, num_thread: 6 })).toEqual({ num_ctx: 8192, num_thread: 6 });
  });
});
