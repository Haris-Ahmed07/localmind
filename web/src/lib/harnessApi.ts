import { apiFetch, apiJson, jsonInit } from './api.js';

// These types mirror server/src/harness/settings.ts, knowledge/store.ts and memory/store.ts.
export const TOOL_NAMES = ['calculator', 'datetime', 'web_search', 'deep_research', 'fetch_url', 'search_documents', 'memory_save', 'memory_search', 'run_code'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export interface HarnessSettings {
  queue: { maxConcurrent: number; maxQueue: number; timeoutS: number; maxSwapDelayS: number; maxPredictDefault: number };
  pinnedModel: string;
  cache: { enabled: boolean; maxEntries: number; maxBytes: number; ttlS: number };
  router: { fast: string; smart: string; coder: string; vision: string; llmClassifier: boolean };
  agent: { tools: Record<ToolName, boolean>; toolTimeoutS: number; totalTimeoutS: number; embeddingModel: string; embedOnCpu: boolean; researchMaxPages: number };
  knowledge: {
    autoKnowledge: boolean;
    /** Collection names. "*" means all collections. */
    autoKnowledgeCollections: string[];
    autoKnowledgeTopK: number;
    autoKnowledgeMinScore: number;
    autoKnowledgeMaxChars: number;
    memoryNoteOnUpload: boolean;
  };
  context: {
    compactAtPercent: number;
    keepRecentTurns: number;
    summarizerModel: string;
    autoMemory: boolean;
    topKMemories: number;
    memoryIdleS: number;
  };
}

export interface ToolStatus {
  name: ToolName;
  enabled: boolean;
  unavailable: string | null;
}

export interface HarnessResponse {
  settings: HarnessSettings;
  tools: ToolStatus[];
}

export type QueuePriority = 'interactive' | 'normal' | 'background';

export interface QueueEntry {
  id: number;
  priority: QueuePriority;
  model: string | null;
  path: string;
  ageMs: number;
}

export interface QueueSnapshot {
  maxConcurrent: number;
  maxQueue: number;
  currentModel: string | null;
  running: QueueEntry[];
  waiting: QueueEntry[];
}

export interface CacheStats {
  enabled: boolean;
  entries: number;
  bytes: number;
  hits: number;
  misses: number;
}

export interface CollectionInfo {
  name: string;
  documents: number;
  chunks: number;
}

export interface SearchHit {
  collection: string;
  document: string;
  text: string;
  score: number;
}

export interface PublicMemory {
  id: string;
  text: string;
  source: 'manual' | 'auto';
  sessionId?: string;
  /** Set when the memory belongs to one project. */
  projectId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryResponse {
  instructions: string;
  memories: PublicMemory[];
}

export const MAX_MEMORY_CHARS = 1000;
export const MAX_INSTRUCTION_CHARS = 20_000;
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const UPLOAD_EXTENSIONS = [
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.pdf', '.json', '.yaml', '.yml', '.toml', '.ini', '.xml', '.html', '.css', '.log', '.sql', '.sh',
  '.js', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.java', '.c', '.h', '.cpp', '.cs', '.go', '.rs', '.rb', '.php', '.kt', '.swift',
];
export const EMBEDDING_SUGGESTIONS = ['embeddinggemma', 'nomic-embed-text'];

interface IntRange {
  label: string;
  value: (s: HarnessSettings) => number;
  min: number;
  max: number;
}

// Same ranges as validateSettings on the server.
const NUMBER_RULES: IntRange[] = [
  { label: 'Max concurrent', value: (s) => s.queue.maxConcurrent, min: 1, max: 16 },
  { label: 'Queue limit', value: (s) => s.queue.maxQueue, min: 1, max: 1000 },
  { label: 'Queue timeout (s)', value: (s) => s.queue.timeoutS, min: 1, max: 86400 },
  { label: 'Max swap delay (s)', value: (s) => s.queue.maxSwapDelayS, min: 0, max: 3600 },
  { label: 'Default max tokens', value: (s) => s.queue.maxPredictDefault, min: 1, max: 1_000_000 },
  { label: 'Cache max entries', value: (s) => s.cache.maxEntries, min: 1, max: 100_000 },
  { label: 'Cache max bytes', value: (s) => s.cache.maxBytes, min: 1024, max: 4 * 1024 ** 3 },
  { label: 'Cache TTL (s)', value: (s) => s.cache.ttlS, min: 1, max: 30 * 86400 },
  { label: 'Tool timeout (s)', value: (s) => s.agent.toolTimeoutS, min: 1, max: 600 },
  { label: 'Deep research pages', value: (s) => s.agent.researchMaxPages, min: 1, max: 8 },
  { label: 'Agent total timeout (s)', value: (s) => s.agent.totalTimeoutS, min: 1, max: 3600 },
  { label: 'Compact at (%)', value: (s) => s.context.compactAtPercent, min: 50, max: 95 },
  { label: 'Keep recent turns', value: (s) => s.context.keepRecentTurns, min: 1, max: 100 },
  { label: 'Top-k memories', value: (s) => s.context.topKMemories, min: 0, max: 50 },
  { label: 'Memory idle (s)', value: (s) => s.context.memoryIdleS, min: 1, max: 86400 },
  { label: 'Knowledge passages', value: (s) => s.knowledge.autoKnowledgeTopK, min: 1, max: 20 },
  { label: 'Knowledge max characters', value: (s) => s.knowledge.autoKnowledgeMaxChars, min: 500, max: 100_000 },
];

export const COLLECTION_FILTER = /^(?:\*|[a-z0-9][a-z0-9_-]{0,63})$/i;
const MIN_SCORE_RANGE = { min: 0, max: 1 } as const;

/** Returns one message per number that is outside the range the server accepts. */
export function validateSettingsForm(settings: HarnessSettings): string[] {
  const problems = NUMBER_RULES.flatMap(({ label, value, min, max }) => {
    const n = value(settings);
    return Number.isInteger(n) && n >= min && n <= max ? [] : [`${label} must be a whole number from ${min} to ${max}`];
  });
  const score = settings.knowledge.autoKnowledgeMinScore;
  if (!Number.isFinite(score) || score < MIN_SCORE_RANGE.min || score > MIN_SCORE_RANGE.max) problems.push('Knowledge minimum score must be from 0 to 1');
  if (!settings.knowledge.autoKnowledgeCollections.every((name) => COLLECTION_FILTER.test(name))) {
    problems.push('Knowledge collections must be names with letters, digits, "-" or "_", or * for all');
  }
  return problems;
}

export type EmbeddingStatus = 'not-set' | 'missing' | 'ok';

/** Ollama lists a model as "name:tag". A name without a tag matches ":latest". */
export function embeddingStatus(model: string, installed: string[]): EmbeddingStatus {
  const wanted = model.trim();
  if (wanted === '') return 'not-set';
  const full = wanted.includes(':') ? wanted : `${wanted}:latest`;
  return installed.includes(full) || installed.includes(wanted) ? 'ok' : 'missing';
}

export interface UploadCheck {
  ok: boolean;
  reason?: string;
}

export function checkUpload(name: string, size: number): UploadCheck {
  const dot = name.lastIndexOf('.');
  const extension = dot >= 0 ? name.slice(dot).toLowerCase() : '';
  if (!UPLOAD_EXTENSIONS.includes(extension)) return { ok: false, reason: `Type not supported: ${extension || name}` };
  if (size === 0) return { ok: false, reason: 'The file is empty' };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, reason: 'Larger than 20 MB' };
  return { ok: true };
}

/** Case-insensitive filter. An empty query keeps everything. */
export function filterMemories(memories: PublicMemory[], query: string): PublicMemory[] {
  const needle = query.trim().toLowerCase();
  return needle === '' ? memories : memories.filter((m) => m.text.toLowerCase().includes(needle));
}

const segment = encodeURIComponent;

export const loadHarness = (signal?: AbortSignal): Promise<HarnessResponse> => apiJson<HarnessResponse>('/admin/harness', undefined, signal);
export interface WebSearchInfo {
  /** Engines of the fast path, in order. */
  fast: string[];
  /** Browser engines. They run when the fast path fails or gives few results. */
  browser: string[];
  browserStatus: 'installed' | 'missing';
}
export const loadWebSearchInfo = (signal?: AbortSignal): Promise<WebSearchInfo> => apiJson<WebSearchInfo>('/admin/harness/web-search', undefined, signal);
export const loadDefaults = (signal?: AbortSignal): Promise<HarnessSettings> => apiJson<HarnessSettings>('/admin/harness/defaults', undefined, signal);
export const saveHarness = (settings: HarnessSettings): Promise<HarnessResponse> =>
  apiJson<HarnessResponse>('/admin/harness', jsonInit('PUT', settings));
export const loadQueue = (signal?: AbortSignal): Promise<QueueSnapshot> => apiJson<QueueSnapshot>('/admin/queue', undefined, signal);
export const loadCacheStats = (signal?: AbortSignal): Promise<CacheStats> => apiJson<CacheStats>('/admin/cache', undefined, signal);
export const clearCache = (): Promise<{ cleared: number }> => apiJson<{ cleared: number }>('/admin/cache', { method: 'DELETE' });

export const listCollections = (signal?: AbortSignal): Promise<CollectionInfo[]> => apiJson<CollectionInfo[]>('/admin/knowledge', undefined, signal);
export const createCollection = (name: string): Promise<CollectionInfo> =>
  apiJson<CollectionInfo>('/admin/knowledge', jsonInit('POST', { name }));
export async function deleteCollection(name: string): Promise<void> {
  await apiFetch(`/admin/knowledge/${segment(name)}`, { method: 'DELETE' });
}
export async function deleteDocument(collection: string, id: string): Promise<void> {
  await apiFetch(`/admin/knowledge/${segment(collection)}/documents/${segment(id)}`, { method: 'DELETE' });
}
export const searchKnowledge = (query: string, collections: string[], k: number): Promise<SearchHit[]> =>
  apiJson<SearchHit[]>('/admin/knowledge/search', jsonInit('POST', { query, collections, k }));

export const loadMemory = (signal?: AbortSignal): Promise<MemoryResponse> => apiJson<MemoryResponse>('/admin/memory', undefined, signal);
export const saveInstructions = (instructions: string): Promise<{ instructions: string }> =>
  apiJson<{ instructions: string }>('/admin/memory/instructions', jsonInit('PUT', { instructions }));
export const addMemory = (text: string): Promise<PublicMemory> => apiJson<PublicMemory>('/admin/memory/items', jsonInit('POST', { text }));
export const updateMemory = (id: string, text: string): Promise<PublicMemory> =>
  apiJson<PublicMemory>(`/admin/memory/items/${segment(id)}`, jsonInit('PUT', { text }));
export async function deleteMemory(id: string): Promise<void> {
  await apiFetch(`/admin/memory/items/${segment(id)}`, { method: 'DELETE' });
}
