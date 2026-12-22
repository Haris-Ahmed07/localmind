import { fetchPublic, type FetchDeps, defaultFetchDeps } from '../tools/ssrf.js';
import { BlockedUrlError, ToolError } from '../tools/types.js';
import type { BrowserPort } from './browser.js';
import { extractReadable, MAX_MARKDOWN_CHARS } from './readable.js';

export interface PageText {
  title: string;
  url: string;
  markdown: string;
  /** True when the browser drew the page. */
  rendered: boolean;
}

/** Less readable text than this means the page probably needs JavaScript. */
const MIN_TEXT_CHARS = 500;
const READABLE = /^(text\/|application\/(json|xml|xhtml))/i;

async function viaHttp(url: string, signal: AbortSignal, deps: FetchDeps, limit: number): Promise<PageText> {
  const response = await fetchPublic(url, signal, deps);
  if (response.status >= 400) throw new ToolError(`The server answered with status ${response.status}`);
  if (!READABLE.test(response.contentType)) throw new ToolError(`Cannot read this content type: ${response.contentType || 'unknown'}`);
  const body = response.body.toString('utf8');
  if (!/html|xml/i.test(response.contentType)) return { title: '', url, markdown: body, rendered: false };
  return { ...extractReadable(body, url, limit), url, rendered: false };
}

async function viaBrowser(url: string, signal: AbortSignal, browser: BrowserPort, limit: number): Promise<PageText> {
  const page = await browser.render(url, signal);
  return { ...extractReadable(page.html, page.finalUrl, limit), url: page.finalUrl, rendered: true };
}

/**
 * Plain HTTP first (SSRF guarded). The browser draws the page when HTTP fails or gives little text.
 * The browser checks every request of the page with the same guard.
 */
export async function readPage(url: string, signal: AbortSignal, browser: BrowserPort, options: { deps?: FetchDeps; limit?: number } = {}): Promise<PageText> {
  const { deps = defaultFetchDeps, limit = MAX_MARKDOWN_CHARS } = options;
  let thin: PageText | null = null;
  try {
    const page = await viaHttp(url, signal, deps, limit);
    if (page.markdown.length >= MIN_TEXT_CHARS || (await browser.status()) !== 'installed') return page;
    thin = page;
  } catch (error) {
    // A blocked address must not get a second try through the browser.
    if (error instanceof BlockedUrlError || signal.aborted || (await browser.status()) !== 'installed') throw error;
  }
  try {
    const page = await viaBrowser(url, signal, browser, limit);
    return thin !== null && thin.markdown.length >= page.markdown.length ? thin : page;
  } catch (error) {
    if (error instanceof BlockedUrlError) throw error;
    if (thin !== null) return thin;
    throw error;
  }
}
