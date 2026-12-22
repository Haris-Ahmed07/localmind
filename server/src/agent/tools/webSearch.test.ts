import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { SearchConfig } from '../../config.js';
import type { BrowserPort, BrowserStatus } from '../web/browser.js';
import { configuredApiEngines } from '../web/apiEngines.js';
import { decodeResultUrl, parseDuckDuckGo } from './duckduckgo.js';
import { ToolError } from './types.js';
import { createWebSearchTool, parseSearchOptions } from './webSearch.js';

const fixture = readFileSync(new URL('./fixtures/ddg-results.html', import.meta.url), 'utf8');
const bing = readFileSync(new URL('../web/fixtures/bing.html', import.meta.url), 'utf8');
const base: SearchConfig = { provider: 'auto', searxngUrl: null, braveApiKey: null };
const context = { signal: new AbortController().signal, collections: [], runState: { webContentRead: false } };

const html = (body: string, status = 200): Response => new Response(body, { status });

function fakeBrowser(status: BrowserStatus, pages: Record<string, string> = {}): BrowserPort & { render: ReturnType<typeof vi.fn> } {
  return {
    status: () => Promise.resolve(status),
    render: vi.fn((url: string) => {
      const key = Object.keys(pages).find((k) => url.includes(k));
      return key === undefined ? Promise.reject(new ToolError('no page')) : Promise.resolve({ html: pages[key] ?? '', finalUrl: url });
    }),
    close: () => Promise.resolve(),
  };
}

describe('parseDuckDuckGo', () => {
  it('reads title, decoded URL and snippet, and skips ads and non-http links', () => {
    expect(parseDuckDuckGo(fixture)).toEqual([
      { title: 'Ollama', url: 'https://ollama.com/', snippet: 'Ollama is the easiest way to run large language models & chat locally.' },
      { title: 'GitHub - ollama/ollama', url: 'https://github.com/ollama/ollama?tab=readme', snippet: 'Get up and running with large language models.' },
    ]);
  });
  it('returns nothing for a page without results', () => {
    expect(parseDuckDuckGo('<html><body>No results</body></html>')).toEqual([]);
  });
});

describe('decodeResultUrl', () => {
  it('decodes the uddg parameter', () => {
    expect(decodeResultUrl('//duckduckgo.com/l/?uddg=https%3A%2F%2Fa.org%2Fx%3Fy%3D1&amp;rut=1')).toBe('https://a.org/x?y=1');
  });
  it('keeps a direct external link', () => {
    expect(decodeResultUrl('https://a.org/p')).toBe('https://a.org/p');
  });
  it('rejects ads, bad schemes and junk', () => {
    expect(decodeResultUrl('//duckduckgo.com/y.js?ad=1')).toBeNull();
    expect(decodeResultUrl('//duckduckgo.com/l/?uddg=javascript%3Aalert(1)')).toBeNull();
    expect(decodeResultUrl('')).toBeNull();
  });
});

describe('configuredApiEngines', () => {
  const both = { searxngUrl: 'http://s', braveApiKey: 'k' };
  it('auto uses every API that is set up', () => {
    expect(configuredApiEngines({ ...base, ...both })).toEqual(['searxng', 'brave']);
    expect(configuredApiEngines({ ...base, braveApiKey: 'k' })).toEqual(['brave']);
    expect(configuredApiEngines(base)).toEqual([]);
  });
  it('an explicit provider picks one, and duckduckgo picks none', () => {
    expect(configuredApiEngines({ ...base, ...both, provider: 'brave' })).toEqual(['brave']);
    expect(configuredApiEngines({ ...base, ...both, provider: 'duckduckgo' })).toEqual([]);
    expect(configuredApiEngines({ ...base, provider: 'searxng' })).toEqual([]);
  });
});

describe('parseSearchOptions', () => {
  it('reads the options and applies defaults', () => {
    expect(parseSearchOptions({})).toEqual({ maxResults: 8, timeRange: null, region: null, site: null, safeSearch: 'moderate' });
    expect(parseSearchOptions({ max_results: 3, time_range: 'week', region: 'DE-de', site: 'GitHub.com', safe_search: 'strict' })).toEqual({ maxResults: 3, timeRange: 'week', region: 'de-de', site: 'github.com', safeSearch: 'strict' });
  });
  it('rejects bad values', () => {
    expect(() => parseSearchOptions({ time_range: 'decade' })).toThrow(ToolError);
    expect(() => parseSearchOptions({ max_results: 99 })).toThrow(/max_results/);
    expect(() => parseSearchOptions({ site: 'a b; rm' })).toThrow(/site/);
    expect(() => parseSearchOptions({ region: 'xx' })).toThrow(/region/);
  });
});

describe('web_search tool', () => {
  const tool = (config: SearchConfig, fetchMock: typeof fetch, browser: BrowserPort, now = () => 0) => createWebSearchTool(config, { fetch: fetchMock, now, browser });

  it('uses only DuckDuckGo HTTP when it gives enough results', async () => {
    const many = Array.from({ length: 4 }, (_, i) => `<a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fsite${i}.com%2F">Site ${i}</a>`).join('');
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html(many)));
    const browser = fakeBrowser('installed');
    const text = await tool(base, fetchMock, browser).run({ query: 'ollama' }, context);
    expect(text).toContain('1. Site 0\nhttps://site0.com/');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://html.duckduckgo.com/html/');
    expect(browser.render).not.toHaveBeenCalled();
  });

  it('adds browser engines when HTTP gives few results and merges them without duplicates', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html(fixture)));
    const browser = fakeBrowser('installed', { 'bing.com': bing });
    const text = await tool(base, fetchMock, browser).run({ query: 'ollama' }, context);
    expect(browser.render).toHaveBeenCalled();
    expect(text).toContain('https://ollama.com/blog');
    expect(text).toContain('https://ollama.com/');
    expect(text.match(/https:\/\/ollama\.com\/\n/g)).toHaveLength(1);
  });

  it('falls back to the browser engines when DuckDuckGo is blocked', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html('<div class="anomaly-modal"></div>', 202)));
    const browser = fakeBrowser('installed', { 'bing.com': bing });
    expect(await tool(base, fetchMock, browser).run({ query: 'ollama' }, context)).toContain('https://ollama.com/blog');
  });

  it('skips an engine that shows a CAPTCHA and still returns the others', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html('<div class="anomaly-modal"></div>', 202)));
    const browser = fakeBrowser('installed', { 'bing.com': '<html>Please solve this CAPTCHA</html>', 'brave.com': readFileSync(new URL('../web/fixtures/brave.html', import.meta.url), 'utf8') });
    const text = await tool(base, fetchMock, browser).run({ query: 'ollama' }, context);
    expect(text).toContain('https://ollama.com/');
  });

  it('says so clearly when every engine fails and there is no browser', async () => {
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html('<div class="anomaly-modal"></div>', 202)));
    await expect(tool(base, fetchMock, fakeBrowser('missing')).run({ query: 'ollama' }, context)).rejects.toThrow(/limiting requests[\s\S]*npm run setup:browser/);
  });

  it('merges a configured SearXNG with DuckDuckGo', async () => {
    const fetchMock = vi.fn<typeof fetch>((url) => Promise.resolve(String(url).startsWith('http://s') ? Response.json({ results: [{ title: 'S', url: 'https://ollama.com', content: 'from searx' }] }) : html(fixture)));
    const text = await tool({ ...base, searxngUrl: 'http://s' }, fetchMock, fakeBrowser('missing')).run({ query: 'ollama' }, context);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(text.match(/ollama\.com\/?\n/g)).toHaveLength(1);
  });

  it('caches results for 10 minutes', async () => {
    let now = 0;
    const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(html(fixture)));
    const search = tool(base, fetchMock, fakeBrowser('missing'), () => now);
    await search.run({ query: 'Ollama' }, context);
    now = 9 * 60_000;
    await search.run({ query: ' ollama ' }, context);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    now = 11 * 60_000;
    await search.run({ query: 'ollama' }, context);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
