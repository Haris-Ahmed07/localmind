import { describe, expect, it } from 'vitest';
import { bestTurboRun, MAX_TURBO_RUNS, nextTurboRun, type TurboCandidate, type TurboRun } from './turboTuner.js';

/** Simulates a model that loads when n-cpu-moe is at least `minOk`. */
function simulate(blockCount: number, minOk: number): TurboRun[] {
  const runs: TurboRun[] = [];
  for (let step = 0; step < 30; step++) {
    const next: TurboCandidate | null = nextTurboRun(blockCount, runs);
    if (!next) break;
    const ok = next.nCpuMoe >= minOk;
    runs.push({ ...next, ok, genTps: ok ? 10 + (next.threads === 6 ? 1 : 0) - next.nCpuMoe * 0.01 : null, promptTps: 100 });
  }
  return runs;
}

describe('nextTurboRun', () => {
  it('finds the smallest n-cpu-moe that loads by binary search', () => {
    const runs = simulate(48, 17);
    const search = runs.filter((run) => run.phase === 'search');
    expect(search.length).toBeLessThanOrEqual(7);
    expect(Math.min(...runs.filter((run) => run.ok).map((run) => run.nCpuMoe))).toBe(17);
  });

  it('then tries +2, +4 and the thread values on the best result', () => {
    const runs = simulate(48, 17);
    expect(runs.filter((run) => run.phase === 'margin').map((run) => run.nCpuMoe)).toEqual([19, 21]);
    expect(runs.filter((run) => run.phase === 'threads').map((run) => run.threads)).toEqual([6, 5]);
    expect(runs.length).toBeLessThanOrEqual(MAX_TURBO_RUNS);
    expect(bestTurboRun(runs)?.threads).toBe(6);
  });

  it('never exceeds the run limit and never repeats a config', () => {
    const runs = simulate(200, 150);
    expect(runs.length).toBeLessThanOrEqual(MAX_TURBO_RUNS);
    const keys = runs.map((run) => `${run.nCpuMoe}/${run.threads ?? '-'}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('stops when nothing loads', () => {
    const runs = simulate(10, 99);
    expect(runs.every((run) => !run.ok)).toBe(true);
    expect(nextTurboRun(10, runs)).toBeNull();
  });

  it('caps the margins at the block count', () => {
    const runs = simulate(20, 19);
    expect(Math.max(...runs.map((run) => run.nCpuMoe))).toBeLessThanOrEqual(20);
  });
});
