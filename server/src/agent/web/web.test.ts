import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bm25Scores, chunkText, tokenize } from './bm25.js';
import { isChallengePage } from './challenge.js';
import { decodeBingUrl, engineUrl, parseBing, parseBraveWeb, relevantHits } from './engines.js';
import { mergeResults, normalizeUrl } from './merge.js';
import { allowRequest } from './netGuard.js';
import { extractReadable } from './readable.js';
import { buildQueries, rankChunks } from './research.js';
import { DEFAULT_SEARCH_OPTIONS } from './types.js';

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const hit = (url: string, title = 't', snippet = ''): { title: string; url: string; snippet: string } => ({ title, url, snippet });

describe('merge and rank', () => {
  it('normalizes http/https, www, slash, hash and tracking parameters', () => {
    const key = normalizeUrl('https://example.com/a');
    expect(normalizeUrl('http://www.Example.com/a/?utm_source=x#top')).toBe(key);
    expect(normalizeUrl('https://example.com/a?id=1')).not.toBe(key);
  });

  it('removes duplicates and keeps the longest snippet', () => {
    const merged = mergeResults([
      { engine: 'a', hits: [hit('https://x.com/p/', 'X', 'short')] },
      { engine: 'b', hits: [hit('http://www.x.com/p', 'X', 'a much longer snippet')] },
    ], 8);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.snippet).toBe('a much longer snippet');
  });

  it('ranks pages that several engines return above single hits', () => {
    const merged = mergeResults([
      { engine: 'a', hits: [hit('https://one.com/'), hit('https://shared.com/')] },
      { engine: 'b', hits: [hit('https://two.com/'), hit('https://shared.com/')] },
    ], 8);
    expect(merged.map((h) => h.url)).toEqual(['https://shared.com/', 'https://one.com/', 'https://two.com/']);
  });

  it('cuts the list and skips empty URLs', () => {
    expect(mergeResults([{ engine: 'a', hits: [hit(''), hit('https://a.com/'), hit('https://b.com/')] }], 1)).toHaveLength(1);
  });
});

describe('isChallengePage', () => {
  it('detects CAPTCHA, bot check and consent pages', () => {
    expect(isChallengePage('<div class="g-recaptcha"></div>')).toBe(true);
    expect(isChallengePage('<title>Just a moment...</title>')).toBe(true);
    expect(isChallengePage('Our systems have detected unusual traffic')).toBe(true);
    expect(isChallengePage('<div class="anomaly-modal">')).toBe(true);
    expect(isChallengePage('<a href="https://consent.google.com/x">')).toBe(true);
  });
  it('accepts a normal page', () => {
    expect(isChallengePage(fixture('bing.html'))).toBe(false);
  });
});

describe('allowRequest (browser route guard)', () => {
  const resolve = (map: Record<string, string[]>) => (host: string): Promise<string[]> => Promise.resolve(map[host] ?? []);
  it('allows public http and https', async () => {
    expect(await allowRequest('https://example.com/x', resolve({ 'example.com': ['93.184.216.34'] }))).toBe(true);
    expect(await allowRequest('http://8.8.8.8/')).toBe(true);
  });
  it('blocks private, loopback, link-local and metadata addresses', async () => {
    for (const url of ['http://127.0.0.1/', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[fd00:ec2::254]/']) expect(await allowRequest(url)).toBe(false);
  });
  it('blocks a name that resolves to a private address or one mixed address', async () => {
    expect(await allowRequest('http://evil.test/', resolve({ 'evil.test': ['10.0.0.1'] }))).toBe(false);
    expect(await allowRequest('http://mixed.test/', resolve({ 'mixed.test': ['8.8.8.8', '127.0.0.1'] }))).toBe(false);
    expect(await allowRequest('http://nowhere.test/', resolve({}))).toBe(false);
  });
  it('blocks file, chrome, data, javascript, ftp and credentials', async () => {
    for (const url of ['file:///etc/passwd', 'chrome://settings', 'data:text/html,x', 'javascript:alert(1)', 'ftp://8.8.8.8/', 'http://user:pw@8.8.8.8/', 'not a url']) expect(await allowRequest(url)).toBe(false);
    expect(await allowRequest('about:blank')).toBe(true);
  });
});

describe('BM25', () => {
  it('tokenizes without stop words', () => {
    expect(tokenize('What is the Flash-Attention?')).toEqual(['flash', 'attention']);
  });
  it('scores matching passages higher', () => {
    const scores = bm25Scores('ollama flash attention', ['Cooking pasta needs salt and water.', 'Ollama can enable flash attention for long prompts.', 'Flash sale today.']);
    expect(scores[1]).toBeGreaterThan(scores[2] ?? 0);
    expect(scores[2]).toBeGreaterThan(scores[0] ?? 1);
    expect(scores[0]).toBe(0);
  });
  it('chunks at paragraph borders', () => {
    const chunks = chunkText(['a'.repeat(500), 'b'.repeat(500), 'c'.repeat(100)].join('\n\n'), 900);
    expect(chunks).toEqual([`${'a'.repeat(500)}`, `${'b'.repeat(500)}\n\n${'c'.repeat(100)}`]);
  });
  it('ranks with BM25 when the embedder fails', async () => {
    const chunks = [{ source: 0, text: 'pasta recipe' }, { source: 1, text: 'flash attention in ollama' }];
    const { ranked, method } = await rankChunks('ollama flash attention', chunks, () => Promise.reject(new Error('no model')));
    expect(method).toBe('bm25');
    expect(ranked[0]?.source).toBe(1);
  });
  it('ranks with embeddings when they work', async () => {
    const chunks = [{ source: 0, text: 'x' }, { source: 1, text: 'y' }];
    const embed = (texts: string[]): Promise<number[][]> => Promise.resolve(texts.map((t) => (t === 'y' || t === 'q' ? [1, 0] : [0, 1])));
    const { ranked, method } = await rankChunks('q', chunks, embed);
    expect(method).toBe('embeddings');
    expect(ranked[0]?.source).toBe(1);
  });
});

describe('buildQueries', () => {
  it('makes 2 to 4 queries from the question', () => {
    const queries = buildQueries('What is ollama flash attention?');
    expect(queries.length).toBeGreaterThanOrEqual(2);
    expect(queries.length).toBeLessThanOrEqual(4);
    expect(new Set(queries).size).toBe(queries.length);
  });
  it('uses the queries of the model when it gives enough', () => {
    expect(buildQueries('q', ['one', 'two', 'one'])).toEqual(['one', 'two']);
  });
});

describe('extractReadable', () => {
  const page = extractReadable(fixture('article.html'), 'https://example.com/post');
  it('keeps the main content as markdown', () => {
    expect(page.title).toContain('Flash attention explained');
    expect(page.markdown).toContain('## Benefits');
    expect(page.markdown).toMatch(/- +Lower memory use for long context/);
    expect(page.markdown).toContain('[original paper](https://example.com/paper)');
    expect(page.markdown).toContain('| Method | Memory |');
    expect(page.markdown).toContain('| Flash | Low |');
  });
  it('drops navigation, footer and scripts', () => {
    expect(page.markdown).not.toContain('Copyright footer');
    expect(page.markdown).not.toContain('menu links');
    expect(page.markdown).not.toContain('alert');
  });
});

describe('engine pages', () => {
  it('parses Bing and decodes the redirect', () => {
    expect(parseBing(fixture('bing.html'))).toEqual([
      { title: 'Ollama blog', url: 'https://ollama.com/blog', snippet: 'News about Ollama.' },
      { title: 'Direct link', url: 'https://example.org/direct', snippet: 'No redirect here.' },
    ]);
    expect(decodeBingUrl('https://www.bing.com/ck/a?u=a1aHR0cHM6Ly9hLmNvbS94')).toBe('https://a.com/x');
    expect(decodeBingUrl('https://www.bing.com/images/search')).toBeNull();
  });
  it('parses Brave web results only', () => {
    expect(parseBraveWeb(fixture('brave.html'))).toEqual([{ title: 'Ollama', url: 'https://ollama.com/', snippet: 'Run models locally.' }]);
  });
  it('drops results that do not match the query', () => {
    const hits = [{ title: 'Ollama docs', url: 'https://a.com/', snippet: '' }, { title: 'Vidmate download', url: 'https://b.com/', snippet: 'apk' }];
    expect(relevantHits(hits, 'ollama flash attention')).toEqual([hits[0]]);
  });
  it('builds URLs with the search options', () => {
    const url = engineUrl('bing', 'ollama', { ...DEFAULT_SEARCH_OPTIONS, timeRange: 'week', site: 'github.com', region: 'de-de' });
    expect(url).toContain('q=ollama%20site%3Agithub.com');
    expect(url).toContain('age-lt10080');
    expect(url).toContain('cc=de');
    expect(engineUrl('brave-web', 'x', { ...DEFAULT_SEARCH_OPTIONS, timeRange: 'day' })).toContain('tf=pd');
  });
});
