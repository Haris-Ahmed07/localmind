import type { SearchConfig } from '../../config.js';
import type { Embedder } from '../../knowledge/embed.js';
import type { BrowserPort } from '../web/browser.js';
import { chunkText, type Chunk } from '../web/bm25.js';
import { mergeResults } from '../web/merge.js';
import { readPage } from '../web/readPage.js';
import { buildQueries, rankChunks } from '../web/research.js';
import { searchMany } from '../web/search.js';
import { DEFAULT_SEARCH_OPTIONS, type Hit } from '../web/types.js';
import { ToolError, stringArg, type Tool } from './types.js';

const DEEP_RESEARCH_LIMIT_MS = 60_000;
/** Work stops a little earlier so the tool can still write its answer. */
const WORK_LIMIT_MS = 55_000;
const MAX_OUTPUT_CHARS = 12_000;
const PASSAGE_BUDGET = 10_000;
const MAX_PASSAGES_PER_SOURCE = 3;
/** Long documents keep their later sections. */
const PAGE_CHARS = 60_000;

export interface DeepResearchDeps {
  config: SearchConfig;
  browser: BrowserPort;
  fetch: typeof fetch;
  /** null when no embedding model is set up. */
  embed: Embedder | null;
  maxPages: () => number;
}

interface Source {
  hit: Hit;
  title: string;
  url: string;
  chunks: string[];
}

function queriesArg(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function format(sources: Source[], picked: Array<{ source: number; text: string }>, method: string): string {
  const used = [...new Set(picked.map((p) => p.source))].sort((a, b) => a - b);
  const number = new Map(used.map((index, n) => [index, n + 1]));
  const list = used.map((index) => `[${number.get(index)}] ${sources[index]?.title || sources[index]?.hit.title} - ${sources[index]?.url}`);
  const passages = picked.map((p) => `[${number.get(p.source)}] ${p.text}`);
  return `Sources:\n${list.join('\n')}\n\nBest passages (ranked by ${method}):\n\n${passages.join('\n\n---\n\n')}`.slice(0, MAX_OUTPUT_CHARS);
}

export function createDeepResearchTool(deps: DeepResearchDeps): Tool {
  return {
    name: 'deep_research',
    description: 'Research a complex question. It runs several searches, reads the top pages and returns the best passages with numbered sources [n]. Cite the numbers in the answer. Takes up to 60 seconds.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The full question to answer.' },
        queries: { type: 'array', items: { type: 'string' }, description: 'Optional: 2 to 4 search queries. They are made from the question when missing.' },
      },
      required: ['question'],
    },
    timeoutMs: DEEP_RESEARCH_LIMIT_MS,
    run: async (args, { signal, progress }) => {
      const question = stringArg(args, 'question').trim();
      const work = AbortSignal.any([signal, AbortSignal.timeout(WORK_LIMIT_MS)]);
      progress?.('Searching…');
      const queries = buildQueries(question, queriesArg(args.queries));
      const searches = await Promise.allSettled(queries.map((q) => searchMany(deps.config, q, DEFAULT_SEARCH_OPTIONS, work, deps)));
      const lists = searches.flatMap((result, i) => (result.status === 'fulfilled' ? [{ engine: queries[i] ?? '', hits: result.value }] : []));
      const hits = mergeResults(lists, deps.maxPages());
      if (hits.length === 0) {
        const failed = searches.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        throw failed?.reason instanceof Error ? failed.reason : new ToolError('The searches found no pages.');
      }

      progress?.(`Reading ${hits.length} pages…`);
      const pages = await Promise.allSettled(hits.map((hit) => readPage(hit.url, work, deps.browser, { limit: PAGE_CHARS })));
      const sources: Source[] = pages.flatMap((result, i) => {
        const hit = hits[i];
        if (result.status !== 'fulfilled' || hit === undefined || result.value.markdown.trim() === '') return [];
        return [{ hit, title: result.value.title, url: result.value.url, chunks: chunkText(result.value.markdown) }];
      });
      if (sources.length === 0) return `Found ${hits.length} pages, but none could be read. Pages: ${hits.map((h) => h.url).join(', ')}`;

      progress?.('Ranking passages…');
      const chunks: Chunk[] = sources.flatMap((source, index) => source.chunks.map((text) => ({ source: index, text })));
      const { ranked, method } = await rankChunks(question, chunks, deps.embed);
      const perSource = new Map<number, number>();
      let used = 0;
      const picked = ranked.filter((chunk) => {
        const count = perSource.get(chunk.source) ?? 0;
        if (count >= MAX_PASSAGES_PER_SOURCE || used + chunk.text.length > PASSAGE_BUDGET) return false;
        perSource.set(chunk.source, count + 1);
        used += chunk.text.length;
        return true;
      });
      return format(sources, picked, method === 'embeddings' ? 'embeddings' : 'BM25');
    },
  };
}
