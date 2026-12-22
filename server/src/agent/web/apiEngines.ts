import type { SearchConfig } from '../../config.js';
import { isPlainObject } from '../../presets.js';
import { ToolError } from '../tools/types.js';
import { queryWithSite } from './query.js';
import { SNIPPET_CHARS, type Hit, type SearchOptions } from './types.js';

const TIMEOUT_MS = 10_000;
const BRAVE_RANGE = { day: 'pd', week: 'pw', month: 'pm', year: 'py' } as const;

export type ApiEngine = 'searxng' | 'brave';

/** Engines with an API that the user set up. DuckDuckGo is always on, so it is not listed. */
export function configuredApiEngines(config: SearchConfig): ApiEngine[] {
  const set: ApiEngine[] = [];
  if (config.searxngUrl !== null && (config.provider === 'auto' || config.provider === 'searxng')) set.push('searxng');
  if (config.braveApiKey !== null && (config.provider === 'auto' || config.provider === 'brave')) set.push('brave');
  return set;
}

function pickHits(items: unknown, urlKey: string, snippetKey: string): Hit[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    if (!isPlainObject(item)) return [];
    const str = (value: unknown): string => (typeof value === 'string' ? value : '');
    return [{ title: str(item.title), url: str(item[urlKey]), snippet: str(item[snippetKey]).slice(0, SNIPPET_CHARS) }];
  });
}

async function getJson(url: string, headers: Record<string, string>, signal: AbortSignal, fetchFn: typeof fetch): Promise<unknown> {
  const response = await fetchFn(url, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
  if (!response.ok) throw new ToolError(`The search service answered with status ${response.status}`);
  return response.json();
}

export async function searchApi(engine: ApiEngine, config: SearchConfig, query: string, options: SearchOptions, signal: AbortSignal, fetchFn: typeof fetch): Promise<Hit[]> {
  const q = encodeURIComponent(queryWithSite(query, options.site));
  const country = options.region?.split('-')[0];
  if (engine === 'searxng') {
    const range = options.timeRange ? `&time_range=${options.timeRange}` : '';
    const lang = options.region?.split('-')[1];
    const safe = `&safesearch=${{ off: 0, moderate: 1, strict: 2 }[options.safeSearch]}`;
    const data = await getJson(`${config.searxngUrl}/search?q=${q}&format=json${range}${lang ? `&language=${encodeURIComponent(lang)}` : ''}${safe}`, {}, signal, fetchFn);
    return pickHits(isPlainObject(data) ? data.results : null, 'url', 'content').slice(0, options.maxResults);
  }
  const extra = `${options.timeRange ? `&freshness=${BRAVE_RANGE[options.timeRange]}` : ''}${country ? `&country=${encodeURIComponent(country)}` : ''}&safesearch=${options.safeSearch}`;
  const data = await getJson(`https://api.search.brave.com/res/v1/web/search?q=${q}&count=${options.maxResults}${extra}`, { 'x-subscription-token': config.braveApiKey ?? '', accept: 'application/json' }, signal, fetchFn);
  return pickHits(isPlainObject(data) && isPlainObject(data.web) ? data.web.results : null, 'url', 'description').slice(0, options.maxResults);
}
