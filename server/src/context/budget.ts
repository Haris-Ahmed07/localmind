const DEFAULT_CHARS_PER_TOKEN = 3.5;
export const DEFAULT_NUM_CTX = 4096;
const DEFAULT_RESERVED_OUTPUT = 1024;
const MIN_CHARS_PER_TOKEN = 1.5;
const MAX_CHARS_PER_TOKEN = 8;
const MIN_CALIBRATION_TOKENS = 50;
const MIN_BUDGET_SHARE = 0.25;
// Ollama can report only the tokens it evaluated when part of the prompt came from its cache.
const CACHED_SAMPLE_RATIO = 0.5;

/** Tokens the prompt may use: the window minus the room kept for the reply. */
export function promptBudget(numCtx: number, numPredict: number | null | undefined): number {
  const reserved = numPredict !== null && numPredict !== undefined && numPredict > 0 ? numPredict : DEFAULT_RESERVED_OUTPUT;
  return Math.max(numCtx - reserved, Math.floor(numCtx * MIN_BUDGET_SHARE));
}

export function estimateTokens(chars: number, charsPerToken: number | null): number {
  return Math.ceil(chars / (charsPerToken ?? DEFAULT_CHARS_PER_TOKEN));
}

/**
 * New chars-per-token ratio from the real prompt_eval_count of the last reply.
 * A sample that is too small or too odd (for example from a prompt cache hit) is ignored.
 */
export function calibrate(previous: number | null, promptChars: number, promptEvalCount: number | null): number | null {
  if (promptEvalCount === null || promptEvalCount < MIN_CALIBRATION_TOKENS || promptChars <= 0) return previous;
  const estimated = estimateTokens(promptChars, previous);
  if (promptEvalCount < estimated * CACHED_SAMPLE_RATIO) return previous;
  const ratio = promptChars / promptEvalCount;
  if (ratio < MIN_CHARS_PER_TOKEN || ratio > MAX_CHARS_PER_TOKEN) return previous;
  return Math.round(ratio * 100) / 100;
}
