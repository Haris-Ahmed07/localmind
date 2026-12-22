import type { Hit } from './types.js';

export interface EngineResults {
  engine: string;
  hits: Hit[];
}

const TRACKING_PARAM = /^(utm_|fbclid$|gclid$|msclkid$|ref$|ref_src$)/i;
// Reciprocal rank fusion. A page that several engines return gets a higher score.
const RRF_K = 60;

/** The same page under http/https, www, a trailing slash or tracking parameters gives one key. */
export function normalizeUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return raw.trim().toLowerCase();
  }
  const kept = [...url.searchParams.entries()].filter(([key]) => !TRACKING_PARAM.test(key)).sort(([a], [b]) => a.localeCompare(b));
  const query = kept.length === 0 ? '' : `?${new URLSearchParams(kept).toString()}`;
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.hostname.toLowerCase().replace(/^www\./, '')}${path}${query}`;
}

/** Merges the result lists of all engines, removes duplicates and ranks the rest. */
export function mergeResults(lists: EngineResults[], max: number): Hit[] {
  const merged = new Map<string, { hit: Hit; score: number; order: number }>();
  let order = 0;
  for (const { hits } of lists) {
    hits.forEach((hit, rank) => {
      if (hit.url === '') return;
      const key = normalizeUrl(hit.url);
      const score = 1 / (RRF_K + rank);
      const known = merged.get(key);
      if (known === undefined) {
        merged.set(key, { hit, score, order: order++ });
        return;
      }
      known.score += score;
      if (hit.snippet.length > known.hit.snippet.length) known.hit = { ...known.hit, snippet: hit.snippet };
      if (known.hit.title === '') known.hit = { ...known.hit, title: hit.title };
    });
  }
  return [...merged.values()].sort((a, b) => b.score - a.score || a.order - b.order).slice(0, max).map((entry) => entry.hit);
}
