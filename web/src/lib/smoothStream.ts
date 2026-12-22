/** Characters per second at the lowest speed. */
export const BASE_RATE = 75;
/** The thinking text may run faster. */
export const THINKING_RATE = 200;
/** The display never lags the model by more than about this many seconds. */
const MAX_LAG_S = 0.35;
/** After the stream ends, the rest is shown within about this many seconds. */
const FLUSH_S = 0.3;
const MS_PER_S = 1000;
/** Longest frame gap that counts. A paused tab must not jump ahead by seconds of backlog. */
const MAX_FRAME_MS = 100;

export interface PaceInput {
  /** The reveal position so far. It may be fractional. */
  position: number;
  /** Characters received so far. */
  received: number;
  /** Milliseconds since the last frame. */
  dtMs: number;
  /** The stream has ended. */
  ended: boolean;
  baseRate?: number;
}

/** Characters per second for a backlog. It grows with the backlog, so the display never stalls or falls far behind. */
export function paceRate(backlog: number, received: number, ended: boolean, baseRate = BASE_RATE): number {
  // The backlog never exceeds what was received, so this rate shows everything within FLUSH_S.
  return ended ? Math.max(baseRate, received / FLUSH_S) : Math.max(baseRate, backlog / MAX_LAG_S);
}

/** The next reveal position, never past what was received. */
export function advance({ position, received, dtMs, ended, baseRate }: PaceInput): number {
  const backlog = received - position;
  if (backlog <= 0) return received;
  const seconds = Math.min(Math.max(dtMs, 0), MAX_FRAME_MS) / MS_PER_S;
  return Math.min(received, position + paceRate(backlog, received, ended, baseRate) * seconds);
}

/** The whole number of characters to show. A surrogate pair is never cut in half. */
export function shownLength(text: string, position: number): number {
  const length = Math.min(text.length, Math.floor(position));
  if (length > 0 && length < text.length) {
    const code = text.charCodeAt(length - 1);
    if (code >= 0xd800 && code <= 0xdbff) return length - 1;
  }
  return length;
}

/** Closes an open code fence in the render copy, so half a code block does not flicker as plain text. */
export function closeOpenFence(markdown: string): string {
  const fences = markdown.match(/^```/gm)?.length ?? 0;
  if (fences % 2 === 0) return markdown;
  return `${markdown}${markdown.endsWith('\n') ? '' : '\n'}\`\`\``;
}

/** Number of recent characters that fade in. */
export const FADE_CHARS = 24;

const BLOCK_CLOSERS = ['</p>', '</li>', '</h1>', '</h2>', '</h3>', '</h4>', '</h5>', '</h6>'];

/** Index of the last closing tag of a paragraph, list item or heading. It is -1 when there is none. */
export const lastBlockEnd = (html: string): number => Math.max(...BLOCK_CLOSERS.map((tag) => html.lastIndexOf(tag)));
