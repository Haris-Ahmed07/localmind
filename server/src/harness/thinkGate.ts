import type { JsonObject } from '../presets.js';

const NATIVE_THINK_PATHS = new Set(['/api/chat', '/api/generate', '/agent/api/chat']);
const OPENAI_THINK_PATHS = new Set(['/v1/chat/completions', '/v1/completions', '/agent/v1/chat/completions']);
export const THINK_NOTICE = 'model has no thinking capability; think ignored';

export interface ThinkGateResult {
  body: JsonObject;
  /** True when the client asked for thinking and the request was changed. */
  ignored: boolean;
}

/**
 * A model without the "thinking" capability gets no think field. Some Ollama versions reject
 * even think:false for such models. "ignored" is true only when the client asked for thinking.
 */
export function stripThinkFields(path: string, body: JsonObject): ThinkGateResult {
  const native = NATIVE_THINK_PATHS.has(path);
  if (!native && !OPENAI_THINK_PATHS.has(path)) return { body, ignored: false };
  const fields = native ? ['think'] : ['think', 'reasoning_effort'];
  const present = fields.filter((field) => body[field] !== undefined);
  if (present.length === 0) return { body, ignored: false };
  const result: JsonObject = { ...body };
  for (const field of present) delete result[field];
  const asked = present.some((field) => body[field] !== false && body[field] !== null && body[field] !== 'none');
  return { body: result, ignored: asked };
}

export const THINK_ALWAYS_NOTICE = 'model always thinks; reasoning returned separately';

const OFF_VALUES = new Set<unknown>([false, null, undefined, 'none', 'false', '']);

export function thinkIsOn(value: unknown): boolean {
  return !OFF_VALUES.has(value);
}

export interface ForceThinkResult {
  body: JsonObject;
  /** True when the client did not ask for thinking and the server turned it on. */
  forced: boolean;
}

/**
 * A model that always thinks cannot turn thinking off: with think:false its reasoning would land in
 * "content". The request therefore always gets think on, so Ollama splits the reasoning into its own field.
 * On /v1 the switch is reasoning_effort. Other paths are not changed.
 */
export function forceThink(path: string, body: JsonObject): ForceThinkResult {
  const native = NATIVE_THINK_PATHS.has(path);
  if (!native && !OPENAI_THINK_PATHS.has(path)) return { body, forced: false };
  const field = native ? 'think' : 'reasoning_effort';
  if (!OFF_VALUES.has(body[field]) && !(body.think === false)) return { body, forced: false };
  const result: JsonObject = { ...body, [field]: native ? true : 'medium' };
  if (!native) delete result.think;
  return { body: result, forced: true };
}
