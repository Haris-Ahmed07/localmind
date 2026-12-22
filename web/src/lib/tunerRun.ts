import { ApiError } from './api.js';
import { chatWithoutThinking, loadedModels, modelCanThink, nsToMs, tokensPerSecond, unloadAllExcept } from './chat.js';
import { gpuShare } from './insight.js';
import { configToOptions, type TuneConfig, type TuneResult } from './tuner.js';

const BENCHMARK_OPTIONS = { num_predict: 128, temperature: 0, seed: 42 };

// About 300 tokens of fixed text, so every config gets the same prompt work.
const BENCHMARK_TEXT = [
  'The harbor town woke before sunrise, when the fishing boats rolled gently against the old stone pier.',
  'Merchants carried crates of salt, wool and dried fruit along the narrow streets toward the market square.',
  'A clock tower with a cracked bell marked the hours, and its sound reached the farms on the northern hills.',
  'In the library above the customs house, a quiet clerk copied maps by hand, one coastline at a time.',
  'Travelers arrived by road and by sea, and each one brought a story, a rumor, or a request for work.',
  'The mayor kept a ledger of every ship, every cargo and every tax, written in a careful, narrow script.',
  'During storms the lighthouse keeper climbed the long spiral stairs and tended the lamp until morning.',
  'Children learned to swim in the shallow cove, while their parents repaired nets on the warm sand.',
  'The bakery opened early, and the smell of bread filled the lanes between the tall wooden houses.',
  'Every autumn the town held a festival with lanterns, music and a long table that stretched across the square.',
  'Engineers planned a new bridge over the river, and they argued about stone, iron and the cost of both.',
  'A small school taught reading, arithmetic and the names of the stars to anyone who wished to learn.',
].join(' ');

export const BENCHMARK_PROMPT = `${BENCHMARK_TEXT}\n\nSummarize the text above in detail, paragraph by paragraph.`;

function failure(config: TuneConfig, error: unknown): TuneResult {
  const message = error instanceof Error ? error.message : String(error);
  return { config, genTps: null, promptTps: null, loadMs: null, gpuPercent: null, error: message };
}

/** Unloads first, so the new load-time settings (context, layers, batch) take effect. */
export async function runBenchmark(model: string, config: TuneConfig, signal: AbortSignal): Promise<TuneResult> {
  try {
    await unloadAllExcept(null, signal);
    const run = await chatWithoutThinking(
      {
        model,
        messages: [{ role: 'user', content: BENCHMARK_PROMPT }],
        stream: true,
        options: { ...BENCHMARK_OPTIONS, ...configToOptions(config) },
      },
      signal,
      undefined,
      { priority: 'background', thinking: await modelCanThink(model, signal) },
    );
    const loaded = (await loadedModels(signal)).find((item) => item.name === model);
    return {
      config,
      genTps: tokensPerSecond(run.stats.evalCount, run.stats.evalDuration),
      promptTps: tokensPerSecond(run.stats.promptEvalCount, run.stats.promptEvalDuration),
      loadMs: nsToMs(run.stats.loadDuration),
      gpuPercent: loaded ? gpuShare(loaded.size, loaded.size_vram).percent : null,
    };
  } catch (error) {
    if (signal.aborted || !(error instanceof ApiError)) throw error;
    return failure(config, error);
  }
}
