export const MAX_TURBO_RUNS = 10;
const MARGINS = [2, 4];
const THREAD_VALUES = [6, 5];
const NEAR_TIE_RATIO = 0.03;

export type TurboPhase = 'search' | 'margin' | 'threads';

export interface TurboRun {
  phase: TurboPhase;
  nCpuMoe: number;
  threads?: number;
  ok: boolean;
  genTps: number | null;
  promptTps: number | null;
  error?: string;
}

export interface TurboCandidate {
  phase: TurboPhase;
  nCpuMoe: number;
  threads?: number;
}

const sameRun = (run: TurboRun, nCpuMoe: number, threads?: number): boolean => run.nCpuMoe === nCpuMoe && run.threads === threads;

export function bestTurboRun(runs: TurboRun[]): TurboRun | null {
  const good = runs.filter((run) => run.ok && run.genTps !== null);
  if (good.length === 0) return null;
  const top = Math.max(...good.map((run) => run.genTps ?? 0));
  const near = good.filter((run) => (run.genTps ?? 0) >= top * (1 - NEAR_TIE_RATIO));
  return near.reduce((a, b) => ((b.promptTps ?? 0) > (a.promptTps ?? 0) ? b : a));
}

/** Binary search state: the smallest n-cpu-moe that loads is between lo and hi. */
function searchBounds(runs: TurboRun[], blockCount: number): { lo: number; hi: number } {
  let lo = 0;
  let hi = blockCount;
  for (const run of runs.filter((r) => r.phase === 'search')) {
    if (run.ok) hi = Math.min(hi, run.nCpuMoe);
    else lo = Math.max(lo, run.nCpuMoe + 1);
  }
  return { lo, hi };
}

/**
 * 1. Binary search for the smallest n-cpu-moe that loads without out-of-memory.
 * 2. Try +2 and +4 on top of it.
 * 3. Try 6 and 5 threads on the best result.
 */
export function nextTurboRun(blockCount: number, runs: TurboRun[]): TurboCandidate | null {
  if (runs.length >= MAX_TURBO_RUNS) return null;
  const { lo, hi } = searchBounds(runs, blockCount);
  if (lo < hi) return { phase: 'search', nCpuMoe: Math.floor((lo + hi) / 2) };

  const smallest = lo;
  if (!runs.some((run) => run.ok && sameRun(run, smallest))) {
    // Everything failed (or the smallest value was never tested). Test the final value once.
    return runs.some((run) => run.phase === 'search' && run.nCpuMoe === smallest && !run.ok) ? null : { phase: 'search', nCpuMoe: smallest };
  }
  for (const margin of MARGINS) {
    const value = Math.min(smallest + margin, blockCount);
    if (value > smallest && !runs.some((run) => sameRun(run, value))) return { phase: 'margin', nCpuMoe: value };
  }
  const best = bestTurboRun(runs);
  if (!best) return null;
  for (const threads of THREAD_VALUES) {
    if (!runs.some((run) => sameRun(run, best.nCpuMoe, threads))) return { phase: 'threads', nCpuMoe: best.nCpuMoe, threads };
  }
  return null;
}
