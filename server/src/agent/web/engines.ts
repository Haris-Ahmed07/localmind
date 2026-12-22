import { JSDOM } from 'jsdom';
import { parseDuckDuckGo } from '../tools/duckduckgo.js';
import { tokenize } from './bm25.js';
import type { BrowserPort } from './browser.js';
import { isChallengePage } from './challenge.js';
import { queryWithSite } from './query.js';
import { SNIPPET_CHARS, type Hit, type SearchOptions, type TimeRange } from './types.js';

export type BrowserEngine = 'bing' | 'brave-web' | 'duckduckgo-browser';

const BING_AGE_MINUTES: Record<TimeRange, number> = { day: 1440, week: 10_080, month: 43_200, year: 525_600 };
const DDG_RANGE: Record<TimeRange, string> = { day: 'd', week: 'w', month: 'm', year: 'y' };
const BRAVE_RANGE: Record<TimeRange, string> = { day: 'pd', week: 'pw', month: 'pm', year: 'py' };
const DDG_SAFE = { off: '-2', moderate: '-1', strict: '1' } as const;

/** Search pages are slow behind a proxy. They get more time than a normal page. */
const SEARCH_TIMEOUT_MS = 25_000;
const RESULT_SELECTOR: Record<BrowserEngine, string> = { bing: 'li.b_algo', 'brave-web': 'div.snippet', 'duckduckgo-browser': 'a.result__a' };

const clean = (text: string | null | undefined): string => (text ?? '').replace(/\s+/g, ' ').trim();

/** "us-en" gives the country "us". */
const country = (region: string | null): string | null => (region === null ? null : (region.split('-')[0] ?? null));

/** Bing wraps links in a redirect. The target is base64url text after "a1" in the `u` parameter. */
export function decodeBingUrl(href: string): string | null {
  try {
    const link = new URL(href, 'https://www.bing.com');
    const encoded = link.searchParams.get('u');
    const target = link.hostname.endsWith('bing.com') && encoded?.startsWith('a1') ? Buffer.from(encoded.slice(2), 'base64url').toString('utf8') : link.href;
    const url = new URL(target);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.hostname.endsWith('bing.com') ? url.href : null;
  } catch {
    return null;
  }
}

export function parseBing(html: string): Hit[] {
  const { document } = new JSDOM(html).window;
  return Array.from(document.querySelectorAll('li.b_algo')).flatMap((item) => {
    const link = item.querySelector('h2 a');
    const url = decodeBingUrl(link?.getAttribute('href') ?? '');
    if (link === null || url === null) return [];
    return [{ title: clean(link.textContent), url, snippet: clean(item.querySelector('.b_caption p, p')?.textContent).slice(0, SNIPPET_CHARS) }];
  });
}

export function parseBraveWeb(html: string): Hit[] {
  const { document } = new JSDOM(html).window;
  return Array.from(document.querySelectorAll('div.snippet[data-type="web"]')).flatMap((item) => {
    const link = item.querySelector('a[href^="http"]');
    const href = link?.getAttribute('href') ?? '';
    if (link === null || new URL(href, 'https://search.brave.com').hostname.endsWith('brave.com')) return [];
    const title = clean(item.querySelector('.title')?.textContent) || clean(link.textContent);
    const snippet = clean(item.querySelector('.snippet-description, .content, .generic-snippet')?.textContent).slice(0, SNIPPET_CHARS);
    return [{ title, url: href, snippet }];
  });
}

export function engineUrl(engine: BrowserEngine, query: string, options: SearchOptions): string {
  const q = encodeURIComponent(queryWithSite(query, options.site));
  const cc = country(options.region);
  if (engine === 'bing') {
    const extra = [
      options.timeRange ? `&qft=${encodeURIComponent(`+filterui:age-lt${BING_AGE_MINUTES[options.timeRange]}`)}` : '',
      cc ? `&cc=${encodeURIComponent(cc)}` : '',
      options.safeSearch === 'strict' ? '&adlt=strict' : options.safeSearch === 'off' ? '&adlt=off' : '',
    ].join('');
    return `https://www.bing.com/search?q=${q}&count=${options.maxResults}${extra}`;
  }
  if (engine === 'brave-web') {
    const extra = [options.timeRange ? `&tf=${BRAVE_RANGE[options.timeRange]}` : '', cc ? `&country=${encodeURIComponent(cc)}` : '', `&safesearch=${options.safeSearch}`].join('');
    return `https://search.brave.com/search?q=${q}${extra}`;
  }
  const extra = [options.timeRange ? `&df=${DDG_RANGE[options.timeRange]}` : '', options.region ? `&kl=${encodeURIComponent(options.region)}` : '', `&kp=${DDG_SAFE[options.safeSearch]}`].join('');
  return `https://html.duckduckgo.com/html/?q=${q}${extra}`;
}

const PARSERS: Record<BrowserEngine, (html: string) => Hit[]> = { bing: parseBing, 'brave-web': parseBraveWeb, 'duckduckgo-browser': parseDuckDuckGo };

/** Some engines answer a doubtful client with results that do not match the query. Such hits are dropped. */
export function relevantHits(hits: Hit[], query: string): Hit[] {
  const terms = tokenize(query);
  if (terms.length === 0) return hits;
  return hits.filter((hit) => {
    const text = `${hit.title} ${hit.snippet} ${hit.url}`.toLowerCase();
    return terms.some((term) => text.includes(term));
  });
}

class EngineBlockedError extends Error {}

/** Runs one search page in the browser. A CAPTCHA, consent page or empty page skips the engine, with a note. */
export async function searchInBrowser(engine: BrowserEngine, browser: BrowserPort, query: string, options: SearchOptions, signal: AbortSignal): Promise<Hit[]> {
  const page = await browser.render(engineUrl(engine, query, options), signal, { timeoutMs: SEARCH_TIMEOUT_MS, waitForSelector: RESULT_SELECTOR[engine] });
  const found = PARSERS[engine](page.html);
  const hits = relevantHits(found, query).slice(0, options.maxResults);
  if (hits.length === 0 && isChallengePage(page.html)) throw new EngineBlockedError(`${engine} showed a CAPTCHA or consent page`);
  if (hits.length === 0 && found.length === 0) throw new EngineBlockedError('no results');
  if (hits.length === 0) throw new EngineBlockedError(`${engine} returned results that do not match the query`);
  return hits;
}
