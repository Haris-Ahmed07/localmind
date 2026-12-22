const OPEN = '<think>';
const CLOSE = '</think>';

export interface ThinkCarry {
  inside: boolean;
  /** Text that may be the start of a tag. It waits for the next chunk. */
  held: string;
}

export interface ThinkSplit {
  content: string;
  thinking: string;
  carry: ThinkCarry;
}

export const NO_CARRY: ThinkCarry = { inside: false, held: '' };

function partialTagLength(lower: string, tag: string): number {
  for (let length = Math.min(tag.length - 1, lower.length); length > 0; length--) {
    if (tag.startsWith(lower.slice(lower.length - length))) return length;
  }
  return 0;
}

/**
 * Safety net: a model can put <think>...</think> into its content. This moves those segments to thinking.
 * A tag can be split across chunks, so the carry keeps a possible tag start for the next call.
 * Text after an unclosed <think> stays thinking.
 */
export function splitThink(chunk: string, carry: ThinkCarry): ThinkSplit {
  let rest = carry.held + chunk;
  let inside = carry.inside;
  let content = '';
  let thinking = '';
  let held = '';
  while (rest !== '') {
    const tag = inside ? CLOSE : OPEN;
    const lower = rest.toLowerCase();
    const at = lower.indexOf(tag);
    if (at === -1) {
      const keep = partialTagLength(lower, tag);
      const text = rest.slice(0, rest.length - keep);
      if (inside) thinking += text;
      else content += text;
      held = rest.slice(rest.length - keep);
      break;
    }
    const text = rest.slice(0, at);
    if (inside) thinking += text;
    else content += text;
    rest = rest.slice(at + tag.length);
    inside = !inside;
  }
  return { content, thinking, carry: { inside, held } };
}

/** Releases held text at the end of the stream. */
export function flushThink(carry: ThinkCarry): { content: string; thinking: string } {
  return carry.inside ? { content: '', thinking: carry.held } : { content: carry.held, thinking: '' };
}
