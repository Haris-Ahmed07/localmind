import { isChallengePage } from '../web/challenge.js';
import { SNIPPET_CHARS, type Hit, type SearchOptions } from '../web/types.js';
import { queryWithSite } from '../web/query.js';
import { htmlToText } from './htmlText.js';
import { ToolError } from './types.js';

const ENDPOINT = 'https://html.duckduckgo.com/html/';
const TIMEOUT_MS = 10_000;
const MAX_BYTES = 1024 * 1024;
// A plain browser identity. It carries no personal data.
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BLOCKED_MESSAGE = 'DuckDuckGo is limiting requests (rate limit or bot check). Try again in a few minutes, or set SEARXNG_URL or BRAVE_API_KEY.';

const RESULT_LINK = /<a\b[^>]*class="[^"]*\bresult__a\b[^"]*"[^>]*>[\s\S]*?<\/a>/gi;
const SNIPPET = /<(?:a|div|td)\b[^>]*class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|td)>/i;

/** DuckDuckGo wraps each result in a redirect link. The real address is in the `uddg` parameter. */
export function decodeResultUrl(href: string): string | null {
  let link: URL;
  try {
    link = new URL(href.replace(/&amp;/g, '&'), 'https://duckduckgo.com');
  } catch {
    return null;
  }
  const target = link.searchParams.get('uddg') ?? (link.hostname.endsWith('duckduckgo.com') ? null : link.href);
  if (target === null) return null; // ads and other DuckDuckGo links
  try {
    const url = new URL(target);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

export function parseDuckDuckGo(html: string, max = 50): Hit[] {
  const links = [...html.matchAll(RESULT_LINK)];
  const hits: Hit[] = [];
  links.forEach((match, index) => {
    const url = decodeResultUrl(/\bhref="([^"]*)"/i.exec(match[0])?.[1] ?? '');
    if (url === null) return;
    const start = (match.index ?? 0) + match[0].length;
    const between = html.slice(start, links[index + 1]?.index ?? html.length);
    const snippet = SNIPPET.exec(between)?.[1] ?? '';
    hits.push({ title: htmlToText(match[0]), url, snippet: htmlToText(snippet).slice(0, SNIPPET_CHARS) });
  });
  return hits.slice(0, max);
}

async function readLimited(response: Response): Promise<string> {
  if (response.body === null) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return text; // The result list sits at the top of the page. Enough is read.
    }
    text += decoder.decode(value, { stream: true });
  }
}

const SAFE = { off: '-2', moderate: '-1', strict: '1' } as const;
const RANGE = { day: 'd', week: 'w', month: 'm', year: 'y' } as const;

export async function searchDuckDuckGo(query: string, options: SearchOptions, signal: AbortSignal, fetchFn: typeof fetch): Promise<Hit[]> {
  const form = new URLSearchParams({ q: queryWithSite(query, options.site), kp: SAFE[options.safeSearch] });
  if (options.region !== null) form.set('kl', options.region);
  if (options.timeRange !== null) form.set('df', RANGE[options.timeRange]);
  const response = await fetchFn(ENDPOINT, {
    method: 'POST',
    redirect: 'error',
    headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
    body: form,
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  const html = await readLimited(response);
  const hits = parseDuckDuckGo(html, options.maxResults);
  if (hits.length > 0) return hits;
  if (response.status === 202 || response.status === 429 || isChallengePage(html)) throw new ToolError(BLOCKED_MESSAGE);
  if (!response.ok) throw new ToolError(`DuckDuckGo answered with status ${response.status}`);
  return hits;
}
