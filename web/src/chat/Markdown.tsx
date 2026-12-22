import { useMemo, type MouseEvent } from 'react';
import type { SourceRef } from '../lib/chatApi.js';
import { knownNumbers, linkCitations } from '../lib/citations.js';
import { renderSafeMarkdown } from '../lib/safeMarkdown.js';
import { closeOpenFence, FADE_CHARS, lastBlockEnd } from '../lib/smoothStream.js';
import { cn } from '../ui/cn.js';
import { prefersReducedMotion } from './useSmoothText.js';

const COPIED_MS = 1400;
const ENTITY = /&(?:#\d+|#x[0-9a-f]+|[a-z]+);/gi;

const dotHtml = (ending: boolean): string => `<span class="stream-dot" aria-hidden="true"${ending ? ' data-ending' : ''}></span>`;

/** The start of the fading tail. It never cuts an HTML entity such as &amp; in two. */
function tailStart(run: string): number {
  let start = Math.max(0, run.length - FADE_CHARS);
  for (const match of run.matchAll(ENTITY)) {
    if (match.index < start && match.index + match[0].length > start) start = match.index;
  }
  return start;
}

/**
 * Puts the streaming dot right after the last word. The last few characters get the fade-in tail.
 * The HTML is already sanitized and only our own markup is added.
 */
function withDot(html: string, ending: boolean, fade: boolean): string {
  const dot = dotHtml(ending);
  const blockEnd = lastBlockEnd(html);
  if (blockEnd < 0) return html + dot;
  const head = html.slice(0, blockEnd);
  const run = /[^<>]*$/.exec(head)?.[0] ?? '';
  if (!fade || ending || run === '') return `${head}${dot}${html.slice(blockEnd)}`;
  const start = tailStart(run);
  const plain = head.slice(0, head.length - run.length) + run.slice(0, start);
  return `${plain}<span class="fade-tail">${run.slice(start)}</span>${dot}${html.slice(blockEnd)}`;
}

interface Props {
  source: string;
  /** The reply is still streaming: a pulsing dot follows the text. */
  cursor?: boolean;
  /** The stream has ended and the last characters are being shown: the dot fades out. */
  ending?: boolean;
  /** Sources of the answer. A [n] in the text becomes a link that opens the file. */
  sources?: SourceRef[];
  onOpenSource?: (source: SourceRef) => void;
  className?: string;
}

/** Renders sanitized markdown. The Copy buttons of the code blocks and the citations work through one click handler. */
export function Markdown({ source, cursor, ending, sources, onOpenSource, className }: Props) {
  const html = useMemo(() => {
    const rendered = renderSafeMarkdown(cursor ? closeOpenFence(source) : source);
    const linked = sources && sources.length > 0 ? linkCitations(rendered, knownNumbers(sources)) : rendered;
    return cursor ? withDot(linked, ending === true, !prefersReducedMotion()) : linked;
  }, [source, cursor, ending, sources]);

  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement;
    const cite = target.closest<HTMLElement>('[data-cite]');
    if (cite) {
      event.preventDefault();
      const found = sources?.find((item) => item.n === Number(cite.dataset.cite));
      if (found) onOpenSource?.(found);
      return;
    }
    const button = target.closest('[data-copy-code]');
    const code = button?.closest('.md-code')?.querySelector('code');
    if (!button || !code) return;
    void navigator.clipboard.writeText(code.textContent ?? '');
    button.textContent = 'Copied';
    setTimeout(() => {
      if (button.isConnected) button.textContent = 'Copy';
    }, COPIED_MS);
  };
  return (
    // The HTML is escaped by renderMarkdown and cleaned by DOMPurify.
    <div className={cn('md', className)} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
