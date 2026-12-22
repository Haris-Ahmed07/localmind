/** Names, numbers and identifiers of a text. The summary must keep them. */
const NUMBER = /\b\d+(?:[.,:/-]\d+)*(?:[A-Za-z]{1,3}\b)?/g;
const IDENTIFIER = /\b(?:[A-Za-z][\w-]*(?:[._/][\w-]+)+|[A-Za-z]+\d\w*|[a-z]+[A-Z]\w*)\b/g;
const PROPER_NAME = /\b(?:[A-Z][a-z]{2,}|[A-Z]{2,})\b/g;
const DECISION_WORD = /\b(?:decid\w*|agree\w*|chose|choose|will|must|should|need to|todo|plan\w*|prefer\w*|like|love|hate|want\w*|always|never|use|using|deadline|budget)\b/i;
const MAX_LINE_CHARS = 220;
const MAX_KEY_LINES = 14;
const SINGLE_DIGIT_WITH_WORD = /^\d$/;

export function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((sentence) => sentence.replace(/\s+/g, ' ').trim()).filter((sentence) => sentence !== '');
}

/** Lower case anchors. A capitalized word at the start of a sentence is not a name, so it is skipped. */
export function anchorsOf(text: string): string[] {
  const found = new Set<string>();
  for (const sentence of sentencesOf(text)) {
    for (const match of sentence.matchAll(NUMBER)) {
      const value = match[0];
      // "1." or "2)" is a list marker. A lone digit counts only when a word follows ("3 servers").
      const next = sentence.slice(match.index + value.length, match.index + value.length + 2);
      if (!SINGLE_DIGIT_WITH_WORD.test(value) || /^\s[A-Za-z]/.test(next)) found.add(value.toLowerCase());
    }
    for (const match of sentence.matchAll(IDENTIFIER)) found.add(match[0].toLowerCase());
    const firstSpace = sentence.indexOf(' ');
    if (firstSpace !== -1) for (const match of sentence.slice(firstSpace).matchAll(PROPER_NAME)) found.add(match[0].toLowerCase());
  }
  return [...found];
}

function missingAnchor(line: string, haystack: string): boolean {
  return anchorsOf(line).some((anchor) => !haystack.includes(anchor));
}

const clip = (line: string): string => (line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS - 3)}...` : line);

/** The sentences that hold a name, a number or a decision. User turns come first. */
export function keyLines(turns: ReadonlyArray<{ role: string; content: string }>): string[] {
  const ordered = [...turns.filter((turn) => turn.role === 'user'), ...turns.filter((turn) => turn.role !== 'user')];
  const lines: string[] = [];
  for (const turn of ordered) {
    for (const sentence of sentencesOf(turn.content)) {
      if (anchorsOf(sentence).length > 0 || DECISION_WORD.test(sentence)) lines.push(clip(sentence));
    }
  }
  return lines.slice(0, MAX_KEY_LINES);
}

/** From the candidate lines, the ones with a name or number that the summary text lacks. */
export function linesWithMissingAnchors(candidates: readonly string[], summaryText: string): string[] {
  const haystack = summaryText.toLowerCase();
  const missing: string[] = [];
  let grown = haystack;
  for (const line of candidates) {
    if (missingAnchor(line, grown)) {
      missing.push(clip(line));
      grown += ` ${line.toLowerCase()}`;
    }
  }
  return missing;
}

/** Share of the anchors that the text still holds. 1 when there are none. */
export function coverage(anchors: readonly string[], text: string): number {
  if (anchors.length === 0) return 1;
  const haystack = text.toLowerCase();
  return anchors.filter((anchor) => haystack.includes(anchor)).length / anchors.length;
}
