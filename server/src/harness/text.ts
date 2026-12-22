const THINK_BLOCK = /<think>[\s\S]*?<\/think>/gi;
const OPEN_THINK = /<think>[\s\S]*$/i;

/** qwen3 can put its reasoning in `content` even with think:false. An unclosed block is cut too. */
export function stripThink(text: string): string {
  return text.replace(THINK_BLOCK, '').replace(OPEN_THINK, '').trim();
}

const REASONING_START = /^(?:okay|ok|alright|hmm|let me|let's|we are|we need|we have|first,|the user|i need|i'll|i will)\b/i;
const ANSWER_MARKER = /^[ \t#*_>-]*(?:final |updated )?(?:summary|answer|output)\b[ \t*_]*:?[ \t*_]*/gim;

/**
 * Some models write their reasoning in the answer ("We are given that..."), then a marker such as "Summary:".
 * When the text starts like reasoning and has a marker line, only the text after the last marker stays.
 * Without a marker the text is unchanged.
 */
export function stripLeadingReasoning(text: string): string {
  const clean = stripThink(text);
  if (!REASONING_START.test(clean)) return clean;
  let end = -1;
  for (const match of clean.matchAll(ANSWER_MARKER)) end = match.index + match[0].length;
  return end === -1 ? clean : clean.slice(end).trim();
}

/** Finds the first JSON value of the wanted kind in model output. Returns null when there is none. */
export function extractJson(text: string, kind: 'array' | 'object'): unknown {
  const clean = stripThink(text);
  const [open, close] = kind === 'array' ? ['[', ']'] : ['{', '}'];
  const start = clean.indexOf(open);
  const end = clean.lastIndexOf(close);
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(clean.slice(start, end + 1));
  } catch {
    return null;
  }
}
