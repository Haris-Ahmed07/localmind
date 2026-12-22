import { isPlainObject, type JsonObject } from '../presets.js';

const KEEP_FULL_TOOL_RESULTS = 2;

/** Replaces all but the newest tool results with a short stub. The model has used them already. */
export function trimToolOutputs(messages: JsonObject[], keep = KEEP_FULL_TOOL_RESULTS): JsonObject[] {
  const toolIndexes = messages.flatMap((m, index) => (isPlainObject(m) && m.role === 'tool' ? [index] : []));
  const stale = new Set(toolIndexes.slice(0, Math.max(0, toolIndexes.length - keep)));
  return messages.map((message, index) => {
    if (!stale.has(index)) return message;
    const length = typeof message.content === 'string' ? message.content.length : 0;
    return { ...message, content: `[tool result elided: ${length} chars]` };
  });
}
