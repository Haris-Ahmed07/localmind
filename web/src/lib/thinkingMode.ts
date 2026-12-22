/** none: no thinking. optional: the user can switch it off. always: the model always reasons. */
export type ThinkingMode = 'none' | 'optional' | 'always';

// Same rules as server/src/harness/capabilities.ts. The server forces think on for 'always' models.
const DISABLE_THINK_SIGNS: RegExp[] = [
  /<think>(?:\s|\\n)*<\/think>/,
  /enable_thinking/,
  /\bnot\s+\$?\.Think\b/,
  /\beq\s+\$?\.Think\s+false\b/,
  /\bne\s+\$?\.Think\s+true\b/,
];

export function classifyThinking(capabilities: readonly string[], template: string): ThinkingMode {
  if (!capabilities.includes('thinking')) return 'none';
  if (template.trim() === '') return 'optional';
  return DISABLE_THINK_SIGNS.some((sign) => sign.test(template)) ? 'optional' : 'always';
}

export const ALWAYS_THINKS_HINT = 'This model always reasons; shown collapsed.';
