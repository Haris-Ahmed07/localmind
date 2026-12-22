import type { SearchConfig } from '../../config.js';
import type { JsonObject } from '../../presets.js';
import type { BrowserPort } from '../web/browser.js';
import { SITE } from '../web/query.js';
import { searchMany } from '../web/search.js';
import { DEFAULT_SEARCH_OPTIONS, MAX_RESULTS, type Hit, type SafeSearch, type SearchOptions, type TimeRange } from '../web/types.js';
import { ToolError, stringArg, type Tool } from './types.js';

const CACHE_TTL_MS = 10 * 60_000;
const CACHE_SIZE = 50;
const TIME_RANGES: readonly TimeRange[] = ['day', 'week', 'month', 'year'];
const SAFE_LEVELS: readonly SafeSearch[] = ['off', 'moderate', 'strict'];
const REGION = /^[a-z]{2}-[a-z]{2}$/i;


export interface WebSearchDeps {
  fetch: typeof fetch;
  now: () => number;
  browser: BrowserPort;
}

function oneOf<T extends string>(args: JsonObject, key: string, allowed: readonly T[]): T | null {
  const value = args[key];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw new ToolError(`Argument "${key}" must be one of: ${allowed.join(', ')}`);
  return value as T;
}

function textArg(args: JsonObject, key: string, pattern: RegExp, hint: string): string | null {
  const value = args[key];
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !pattern.test(value.trim())) throw new ToolError(`Argument "${key}" must be ${hint}`);
  return value.trim().toLowerCase();
}

export function parseSearchOptions(args: JsonObject): SearchOptions {
  const max = args.max_results;
  if (max !== undefined && (typeof max !== 'number' || !Number.isInteger(max) || max < 1 || max > MAX_RESULTS)) throw new ToolError(`Argument "max_results" must be an integer from 1 to ${MAX_RESULTS}`);
  return {
    maxResults: max ?? DEFAULT_SEARCH_OPTIONS.maxResults,
    timeRange: oneOf(args, 'time_range', TIME_RANGES),
    region: textArg(args, 'region', REGION, 'a region such as "us-en"'),
    site: textArg(args, 'site', SITE, 'a host name such as "github.com"'),
    safeSearch: oneOf(args, 'safe_search', SAFE_LEVELS) ?? DEFAULT_SEARCH_OPTIONS.safeSearch,
  };
}

const formatHits = (hits: Hit[]): string => (hits.length === 0 ? 'No results.' : hits.map((h, i) => `${i + 1}. ${h.title}\n${h.url}\n${h.snippet}`).join('\n\n'));

const WEB_SEARCH_PARAMETERS: JsonObject = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'What to search for.' },
    max_results: { type: 'integer', minimum: 1, maximum: MAX_RESULTS, description: `How many results. Default ${MAX_RESULTS}.` },
    time_range: { type: 'string', enum: [...TIME_RANGES], description: 'Only pages from the last day, week, month or year.' },
    region: { type: 'string', description: 'Country and language, for example "us-en" or "de-de".' },
    site: { type: 'string', description: 'Only this site, for example "github.com".' },
    safe_search: { type: 'string', enum: [...SAFE_LEVELS], description: 'Adult content filter. Default moderate.' },
  },
  required: ['query'],
};

export function createWebSearchTool(config: SearchConfig, deps: WebSearchDeps): Tool {
  // Map keeps insertion order. The first key is the oldest entry.
  const cache = new Map<string, { text: string; at: number }>();
  return {
    name: 'web_search',
    description: `Search the web with several engines. Returns up to ${MAX_RESULTS} merged results with title, URL and a short snippet. Use deep_research for complex questions.`,
    parameters: WEB_SEARCH_PARAMETERS,
    run: async (args, { signal }) => {
      const query = stringArg(args, 'query').trim();
      const options = parseSearchOptions(args);
      const key = JSON.stringify([query.toLowerCase(), options]);
      const cached = cache.get(key);
      if (cached !== undefined && deps.now() - cached.at < CACHE_TTL_MS) {
        cache.delete(key);
        cache.set(key, cached); // most recent use goes last
        return cached.text;
      }
      const text = formatHits(await searchMany(config, query, options, signal, deps));
      cache.delete(key);
      cache.set(key, { text, at: deps.now() });
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string);
      return text;
    },
  };
}
