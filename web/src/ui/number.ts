/** Pure helpers for NumberInput. They live apart so they are easy to test. */

export interface NumberBounds {
  min?: number;
  max?: number;
}

export function clampNumber(value: number, { min, max }: NumberBounds): number {
  let result = value;
  if (min !== undefined && result < min) result = min;
  if (max !== undefined && result > max) result = max;
  return result;
}

/** Counts the decimals of a step, so 0.1 gives 1. */
function decimalsOf(step: number): number {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * Turns the text of a field into a number inside the bounds.
 * Empty or invalid text gives `null`. A step rounds the value to the step grid that starts at `min`.
 */
export function parseNumber(text: string, { min, max, step }: NumberBounds & { step?: number }): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  let result = parsed;
  if (step !== undefined && step > 0) {
    const origin = min ?? 0;
    const digits = Math.max(decimalsOf(step), decimalsOf(origin));
    result = Number((origin + Math.round((parsed - origin) / step) * step).toFixed(digits));
  }
  return clampNumber(result, { min, max });
}
