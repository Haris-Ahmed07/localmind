import type { SearchConfig } from '../../config.js';
import { searchDuckDuckGo } from '../tools/duckduckgo.js';
import { ToolError } from '../tools/types.js';
import { configuredApiEngines, searchApi } from './apiEngines.js';
import { BROWSER_MISSING_HINT, type BrowserPort } from './browser.js';
import { searchInBrowser, type BrowserEngine } from './engines.js';
import { mergeResults, type EngineResults } from './merge.js';
import type { Hit, SearchOptions } from './types.js';

/** With fewer merged results than this, the browser engines run too. */
const FEW_RESULTS = 3;

export interface SearchDeps {
  fetch: typeof fetch;
  browser: BrowserPort;
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * Fast path: DuckDuckGo over HTTP plus the configured APIs, all at once.
 * Browser engines (Bing, Brave Search web page) run when the fast path fails or gives few results.
 * The results of all engines are merged, deduplicated and ranked.
 */
export async function searchMany(config: SearchConfig, query: string, options: SearchOptions, signal: AbortSignal, deps: SearchDeps): Promise<Hit[]> {
  const lists: EngineResults[] = [];
  const notes: string[] = [];
  const collect = (names: string[], results: PromiseSettledResult<Hit[]>[]): void => {
    results.forEach((result, index) => {
      const engine = names[index] ?? 'engine';
      if (result.status === 'fulfilled') lists.push({ engine, hits: result.value });
      else notes.push(`${engine}: ${reason(result.reason)}`);
    });
  };

  const fast: Array<[string, Promise<Hit[]>]> = [
    ['duckduckgo', searchDuckDuckGo(query, options, signal, deps.fetch)],
    ...configuredApiEngines(config).map((engine): [string, Promise<Hit[]>] => [engine, searchApi(engine, config, query, options, signal, deps.fetch)]),
  ];
  collect(fast.map(([name]) => name), await Promise.allSettled(fast.map(([, work]) => work)));

  const duckFailed = !lists.some((list) => list.engine === 'duckduckgo');
  if (mergeResults(lists, options.maxResults).length < FEW_RESULTS && !signal.aborted) {
    if ((await deps.browser.status()) === 'installed') {
      const engines: BrowserEngine[] = duckFailed ? ['bing', 'brave-web', 'duckduckgo-browser'] : ['bing', 'brave-web'];
      collect(engines, await Promise.allSettled(engines.map((engine) => searchInBrowser(engine, deps.browser, query, options, signal))));
    } else if (duckFailed) {
      notes.push(BROWSER_MISSING_HINT);
    }
  }

  const merged = mergeResults(lists, options.maxResults);
  if (merged.length === 0 && notes.length > 0) throw new ToolError(`Web search failed. ${notes.join(' | ')}`);
  return merged;
}
