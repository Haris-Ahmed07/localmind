export interface TuneConfig {
  num_ctx: number;
  num_thread?: number;
  num_batch?: number;
  num_gpu?: number;
}

export interface TuneResult {
  config: TuneConfig;
  genTps: number | null;
  promptTps: number | null;
  loadMs: number | null;
  gpuPercent: number | null;
  error?: string;
}

export interface TunerInput {
  minContext: number;
  modelContext: number | null;
  blockCount: number | null;
}

export const MAX_RUNS = 12;
const CONTEXT_STEPS = [4096, 8192, 16384, 32768];
const THREAD_VALUES: Array<number | undefined> = [undefined, 6, 5, 12];
const BATCH_VALUES: Array<number | undefined> = [undefined, 1024];
const GPU_LAYER_OFFSETS = [-2, 2, 4];
const NEAR_TIE_RATIO = 0.03;
// At this GPU share the model is fully in VRAM, so a bigger context may still fit.
const FULL_GPU_PERCENT = 99;

function configKey(config: TuneConfig): string {
  return JSON.stringify([config.num_ctx, config.num_thread ?? null, config.num_batch ?? null, config.num_gpu ?? null]);
}

export function contextChoices(modelContext: number | null): number[] {
  const choices = CONTEXT_STEPS.filter((step) => modelContext === null || step <= modelContext);
  return choices.length > 0 ? choices : [CONTEXT_STEPS[0] as number];
}

function isValid(result: TuneResult): result is TuneResult & { genTps: number } {
  return result.error === undefined && result.genTps !== null;
}

/** Best generation speed wins. Within 3% of the top, prompt speed breaks the tie. */
export function pickBest(results: TuneResult[]): TuneResult | null {
  const valid = results.filter(isValid);
  if (valid.length === 0) return null;
  const top = Math.max(...valid.map((r) => r.genTps));
  const nearTop = valid.filter((r) => r.genTps >= top * (1 - NEAR_TIE_RATIO));
  return nearTop.reduce((a, b) => ((b.promptTps ?? 0) > (a.promptTps ?? 0) ? b : a));
}

function withValue(base: TuneConfig, key: 'num_thread' | 'num_batch' | 'num_gpu', value: number | undefined): TuneConfig {
  const next: TuneConfig = { ...base };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

function gpuValues(baseline: TuneResult, blockCount: number | null): number[] {
  if (blockCount === null || baseline.gpuPercent === null) return [];
  const auto = Math.round((baseline.gpuPercent / 100) * blockCount);
  const values = GPU_LAYER_OFFSETS.map((offset) => Math.min(Math.max(auto + offset, 1), blockCount + 1));
  return [...new Set(values)].filter((value) => value !== auto);
}

/**
 * Greedy search: one parameter at a time, built on the best result so far.
 * The first run is always the baseline with every other value unset (num_gpu auto).
 */
export function nextCandidate(input: TunerInput, results: TuneResult[]): TuneConfig | null {
  if (results.length >= MAX_RUNS) return null;
  const startContext = Math.min(input.minContext, input.modelContext ?? input.minContext);
  const baseline = results[0];
  if (!baseline) return { num_ctx: startContext };
  const best = pickBest(results);
  if (!best) return null;

  const stepUp = CONTEXT_STEPS.find((step) => step > startContext);
  const contextFits =
    stepUp !== undefined && (input.modelContext === null || stepUp <= input.modelContext) && (best.gpuPercent ?? 0) >= FULL_GPU_PERCENT;
  const variants: TuneConfig[] = [
    ...(contextFits ? [{ ...best.config, num_ctx: stepUp }] : []),
    ...THREAD_VALUES.map((value) => withValue(best.config, 'num_thread', value)),
    ...BATCH_VALUES.map((value) => withValue(best.config, 'num_batch', value)),
    ...(best.config.num_gpu === undefined ? [] : [withValue(best.config, 'num_gpu', undefined)]),
    ...gpuValues(baseline, input.blockCount).map((value) => withValue(best.config, 'num_gpu', value)),
  ];
  const tried = new Set(results.map((r) => configKey(r.config)));
  return variants.find((candidate) => !tried.has(configKey(candidate))) ?? null;
}

/** Only the non-default keys of the winning config go into the preset. */
export function configToOptions(config: TuneConfig): Record<string, number> {
  const options: Record<string, number> = { num_ctx: config.num_ctx };
  if (config.num_thread !== undefined) options.num_thread = config.num_thread;
  if (config.num_batch !== undefined) options.num_batch = config.num_batch;
  if (config.num_gpu !== undefined) options.num_gpu = config.num_gpu;
  return options;
}
