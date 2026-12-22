export interface Hit {
  title: string;
  url: string;
  snippet: string;
}

export type TimeRange = 'day' | 'week' | 'month' | 'year';
export type SafeSearch = 'off' | 'moderate' | 'strict';

export interface SearchOptions {
  maxResults: number;
  timeRange: TimeRange | null;
  /** Language and country such as "us-en". */
  region: string | null;
  /** A host name such as "github.com". */
  site: string | null;
  safeSearch: SafeSearch;
}

export const MAX_RESULTS = 8;
export const SNIPPET_CHARS = 300;
export const DEFAULT_SEARCH_OPTIONS: SearchOptions = { maxResults: MAX_RESULTS, timeRange: null, region: null, site: null, safeSearch: 'moderate' };
