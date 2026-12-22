import type { SourceRef } from './chatApi.js';

const SKIPPED = /(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<a\s[\s\S]*?<\/a>|<[^>]+>)/;
const CITATION = /\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g;

const WORD_JOINER = '\u2060';

const sup = (n: number): string =>
  `<sup class="cite"><a href="#source-${n}" data-cite="${n}" role="button" aria-label="Open source ${n}">${n}</a></sup>`;

/**
 * Turns [n] and [n, m] in sanitized HTML into superscript links. Code, links and tags stay as they are.
 * Only numbers that match a real source are linked, so a stray "[3]" in the text stays plain.
 */
export function linkCitations(html: string, known: ReadonlySet<number>): string {
  if (known.size === 0) return html;
  return html
    .split(SKIPPED)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      return part.replace(CITATION, (whole, list: string) => {
        const numbers = list.split(',').map((item) => Number(item.trim()));
        // A word joiner keeps a list such as [2, 3] on one line.
        return numbers.every((n) => known.has(n)) ? numbers.map(sup).join(WORD_JOINER) : whole;
      });
    })
    .join('');
}

export const knownNumbers = (sources: readonly SourceRef[]): Set<number> => new Set(sources.map((source) => source.n));

/** One chip per file. A file that was cited from several passages lists all its numbers. */
export interface SourceGroup {
  docId: string;
  collection: string;
  name: string;
  numbers: number[];
  best: SourceRef;
}

export function groupSources(sources: readonly SourceRef[]): SourceGroup[] {
  const groups = new Map<string, SourceGroup>();
  for (const source of sources) {
    const key = `${source.collection}\0${source.docId}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { docId: source.docId, collection: source.collection, name: source.name, numbers: [source.n], best: source });
    else {
      group.numbers.push(source.n);
      if (source.score > group.best.score) group.best = source;
    }
  }
  return [...groups.values()];
}

/** Reads the `sources` list of a stream line. Items with a wrong shape are dropped. */
export function parseSources(value: unknown): SourceRef[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown): SourceRef[] => {
    if (typeof item !== 'object' || item === null) return [];
    const { n, collection, docId, name, chunk, score } = item as Record<string, unknown>;
    if (typeof n !== 'number' || typeof collection !== 'string' || typeof docId !== 'string' || typeof name !== 'string') return [];
    return [{ n, collection, docId, name, chunk: typeof chunk === 'number' ? chunk : null, score: typeof score === 'number' ? score : 0 }];
  });
}
