/** Text that is ready to speak, and how much of the raw input it used. */
export interface TakenSentences {
  sentences: string[];
  /** Characters of the input that are done. The next call starts here. */
  used: number;
}

/** A shorter sentence waits for the next one, so the voice does not speak "Sure." alone. */
const MIN_CHUNK_CHARS = 24;
const MAX_CHUNK_CHARS = 240;
const FENCE = '```';
const TERMINATORS = new Set(['.', '!', '?', '۔', '؟', '…']);
const CLOSERS = new Set(['"', "'", ')', ']', '”', '’']);
const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'eg', 'ie', 'no', 'fig']);

/** Removes Markdown marks that a voice would read out loud. Code blocks are dropped. */
export function toSpeakable(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function endsAbbreviation(text: string, dot: number): boolean {
  let start = dot;
  while (start > 0 && /[A-Za-z0-9.]/.test(text[start - 1] ?? '')) start--;
  const word = text.slice(start, dot).toLowerCase().replace(/\./g, '');
  return word.length === 1 || /^\d+$/.test(word) || ABBREVIATIONS.has(word);
}

/** End offsets (after the spaces) of the complete sentences in text. */
function boundaries(text: string): number[] {
  const ends: number[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i] ?? '';
    if (char === '\n') {
      let next = i;
      while (/\s/.test(text[next] ?? '')) next++;
      ends.push(next);
      i = next;
      continue;
    }
    if (!TERMINATORS.has(char)) {
      i++;
      continue;
    }
    let after = i + 1;
    while (TERMINATORS.has(text[after] ?? '') || CLOSERS.has(text[after] ?? '')) after++;
    const spaced = /\s/.test(text[after] ?? '');
    if (spaced && !(char === '.' && after === i + 1 && endsAbbreviation(text, i))) {
      while (/\s/.test(text[after] ?? '')) after++;
      ends.push(after);
    }
    i = after;
  }
  return ends;
}

/** Cuts a long text at the last comma, or the last space, before the limit. */
export function splitLong(text: string, max: number = MAX_CHUNK_CHARS): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const comma = Math.max(window.lastIndexOf(', '), window.lastIndexOf('; '), window.lastIndexOf(': '));
    const cut = comma > max / 2 ? comma + 1 : window.lastIndexOf(' ') > 0 ? window.lastIndexOf(' ') : max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest !== '') parts.push(rest);
  return parts;
}

/**
 * Takes the sentences that are complete in a growing Markdown text. Call it again with the text after `used`.
 * With `final` the rest is taken too. An open code block waits until it closes (or is dropped when final).
 */
export function takeSentences(text: string, final: boolean): TakenSentences {
  const fences = text.split(FENCE).length - 1;
  const open = fences % 2 === 1;
  const limit = open ? text.lastIndexOf(FENCE) : text.length;
  // A closed code block becomes blank space of the same length, so the offsets stay true.
  const safe = text.slice(0, limit).replace(/```[\s\S]*?```/g, (block) => `\n${' '.repeat(block.length - 1)}`);
  const ends = boundaries(safe);
  if (final) ends.push(safe.length);

  const sentences: string[] = [];
  let used = 0;
  let pending = '';
  let pendingEnd = 0;
  for (const end of ends) {
    if (end <= pendingEnd) continue;
    const clean = toSpeakable(safe.slice(pendingEnd, end));
    if (clean === '') {
      pendingEnd = end;
      if (pending === '') used = end;
      continue;
    }
    pending = pending === '' ? clean : `${pending} ${clean}`;
    pendingEnd = end;
    if (pending.length >= MIN_CHUNK_CHARS || final) {
      sentences.push(...splitLong(pending));
      pending = '';
      used = end;
    }
  }
  // An open fence in a final text is dropped, so the text counts as used.
  return { sentences, used: final ? text.length : used };
}
