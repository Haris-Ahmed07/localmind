import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../atomicFile.js';
import { isPlainObject, type JsonObject } from '../presets.js';

export const TOOL_NAMES = ['calculator', 'datetime', 'web_search', 'deep_research', 'fetch_url', 'search_documents', 'memory_save', 'memory_search', 'run_code'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export interface HarnessSettings {
  queue: { maxConcurrent: number; maxQueue: number; timeoutS: number; maxSwapDelayS: number; maxPredictDefault: number };
  pinnedModel: string;
  cache: { enabled: boolean; maxEntries: number; maxBytes: number; ttlS: number };
  router: { fast: string; smart: string; coder: string; vision: string; llmClassifier: boolean };
  agent: { tools: Record<ToolName, boolean>; toolTimeoutS: number; totalTimeoutS: number; embeddingModel: string; embedOnCpu: boolean; researchMaxPages: number };
  /**
   * Knowledge base use in chat. A request must still ask for it with agent.autoKnowledge.
   * `autoKnowledge` is the default of the dashboard Chat toggle. It does not inject anything by itself.
   */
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

export class HarnessValidationError extends Error {}

export const DEFAULT_SETTINGS: HarnessSettings = {
  queue: { maxConcurrent: 1, maxQueue: 50, timeoutS: 300, maxSwapDelayS: 20, maxPredictDefault: 4096 },
  pinnedModel: '',
  cache: { enabled: false, maxEntries: 200, maxBytes: 50 * 1024 * 1024, ttlS: 3600 },
  router: { fast: '', smart: '', coder: '', vision: '', llmClassifier: false },
  agent: {
    tools: {
      calculator: true, datetime: true, web_search: true, deep_research: true, fetch_url: true,
      search_documents: true, memory_save: true, memory_search: true, run_code: false,
    },
    toolTimeoutS: 20,
    totalTimeoutS: 180,
    embeddingModel: '',
    embedOnCpu: true,
    researchMaxPages: 6,
  },
  knowledge: {
    autoKnowledge: true,
    autoKnowledgeCollections: ['chat-uploads'],
    autoKnowledgeTopK: 4,
    autoKnowledgeMinScore: 0.35,
    autoKnowledgeMaxChars: 6000,
    memoryNoteOnUpload: true,
  },
  context: { compactAtPercent: 75, keepRecentTurns: 6, summarizerModel: '', autoMemory: false, topKMemories: 5, memoryIdleS: 300 },
};

const MAX_MODEL_LENGTH = 200;
const MAX_COLLECTION_FILTERS = 100;
const COLLECTION_FILTER = /^(?:\*|[a-z0-9][a-z0-9_-]{0,63})$/i;

function section(raw: unknown, name: string): JsonObject {
  if (raw === undefined) return {};
  if (!isPlainObject(raw)) throw new HarnessValidationError(`"${name}" must be an object`);
  return raw;
}

function int(raw: JsonObject, key: string, fallback: number, min: number, max: number, where: string): number {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HarnessValidationError(`"${where}.${key}" must be an integer from ${min} to ${max}`);
  }
  return value;
}

function bool(raw: JsonObject, key: string, fallback: boolean, where: string): boolean {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw new HarnessValidationError(`"${where}.${key}" must be true or false`);
  return value;
}

function model(raw: JsonObject, key: string, fallback: string, where: string): string {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > MAX_MODEL_LENGTH) throw new HarnessValidationError(`"${where}.${key}" must be a model name`);
  return value.trim();
}

function number(raw: JsonObject, key: string, fallback: number, min: number, max: number, where: string): number {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new HarnessValidationError(`"${where}.${key}" must be a number from ${min} to ${max}`);
  }
  return value;
}

function collectionList(raw: JsonObject, key: string, fallback: string[], where: string): string[] {
  const value = raw[key];
  if (value === undefined) return fallback;
  if (!Array.isArray(value) || value.length > MAX_COLLECTION_FILTERS || !value.every((item) => typeof item === 'string' && COLLECTION_FILTER.test(item))) {
    throw new HarnessValidationError(`"${where}.${key}" must be a list of collection names, or "*" for all`);
  }
  return [...new Set((value as string[]).map((item) => item.toLowerCase()))];
}

/** Missing keys take the current value, so a partial update never resets other settings. */
export function validateSettings(input: unknown, base: HarnessSettings = DEFAULT_SETTINGS): HarnessSettings {
  if (!isPlainObject(input)) throw new HarnessValidationError('Settings must be a JSON object');
  const q = section(input.queue, 'queue');
  const c = section(input.cache, 'cache');
  const r = section(input.router, 'router');
  const a = section(input.agent, 'agent');
  const x = section(input.context, 'context');
  const k = section(input.knowledge, 'knowledge');
  const tools = section(a.tools, 'agent.tools');
  const nextTools = { ...base.agent.tools };
  for (const [name, value] of Object.entries(tools)) {
    if (!(TOOL_NAMES as readonly string[]).includes(name)) throw new HarnessValidationError(`Unknown tool "${name}"`);
    if (typeof value !== 'boolean') throw new HarnessValidationError(`"agent.tools.${name}" must be true or false`);
    nextTools[name as ToolName] = value;
  }
  return {
    queue: {
      maxConcurrent: int(q, 'maxConcurrent', base.queue.maxConcurrent, 1, 16, 'queue'),
      maxQueue: int(q, 'maxQueue', base.queue.maxQueue, 1, 1000, 'queue'),
      timeoutS: int(q, 'timeoutS', base.queue.timeoutS, 1, 86400, 'queue'),
      maxSwapDelayS: int(q, 'maxSwapDelayS', base.queue.maxSwapDelayS, 0, 3600, 'queue'),
      maxPredictDefault: int(q, 'maxPredictDefault', base.queue.maxPredictDefault, 1, 1_000_000, 'queue'),
    },
    pinnedModel: model(input, 'pinnedModel', base.pinnedModel, 'settings'),
    cache: {
      enabled: bool(c, 'enabled', base.cache.enabled, 'cache'),
      maxEntries: int(c, 'maxEntries', base.cache.maxEntries, 1, 100_000, 'cache'),
      maxBytes: int(c, 'maxBytes', base.cache.maxBytes, 1024, 4 * 1024 ** 3, 'cache'),
      ttlS: int(c, 'ttlS', base.cache.ttlS, 1, 30 * 86400, 'cache'),
    },
    router: {
      fast: model(r, 'fast', base.router.fast, 'router'),
      smart: model(r, 'smart', base.router.smart, 'router'),
      coder: model(r, 'coder', base.router.coder, 'router'),
      vision: model(r, 'vision', base.router.vision, 'router'),
      llmClassifier: bool(r, 'llmClassifier', base.router.llmClassifier, 'router'),
    },
    agent: {
      tools: nextTools,
      toolTimeoutS: int(a, 'toolTimeoutS', base.agent.toolTimeoutS, 1, 600, 'agent'),
      totalTimeoutS: int(a, 'totalTimeoutS', base.agent.totalTimeoutS, 1, 3600, 'agent'),
      embeddingModel: model(a, 'embeddingModel', base.agent.embeddingModel, 'agent'),
      embedOnCpu: bool(a, 'embedOnCpu', base.agent.embedOnCpu, 'agent'),
      researchMaxPages: int(a, 'researchMaxPages', base.agent.researchMaxPages, 1, 8, 'agent'),
    },
    knowledge: {
      autoKnowledge: bool(k, 'autoKnowledge', base.knowledge.autoKnowledge, 'knowledge'),
      autoKnowledgeCollections: collectionList(k, 'autoKnowledgeCollections', base.knowledge.autoKnowledgeCollections, 'knowledge'),
      autoKnowledgeTopK: int(k, 'autoKnowledgeTopK', base.knowledge.autoKnowledgeTopK, 1, 20, 'knowledge'),
      autoKnowledgeMinScore: number(k, 'autoKnowledgeMinScore', base.knowledge.autoKnowledgeMinScore, 0, 1, 'knowledge'),
      autoKnowledgeMaxChars: int(k, 'autoKnowledgeMaxChars', base.knowledge.autoKnowledgeMaxChars, 500, 100_000, 'knowledge'),
      memoryNoteOnUpload: bool(k, 'memoryNoteOnUpload', base.knowledge.memoryNoteOnUpload, 'knowledge'),
    },
    context: {
      compactAtPercent: int(x, 'compactAtPercent', base.context.compactAtPercent, 50, 95, 'context'),
      keepRecentTurns: int(x, 'keepRecentTurns', base.context.keepRecentTurns, 1, 100, 'context'),
      summarizerModel: model(x, 'summarizerModel', base.context.summarizerModel, 'context'),
      autoMemory: bool(x, 'autoMemory', base.context.autoMemory, 'context'),
      topKMemories: int(x, 'topKMemories', base.context.topKMemories, 0, 50, 'context'),
      memoryIdleS: int(x, 'memoryIdleS', base.context.memoryIdleS, 1, 86400, 'context'),
    },
  };
}

/** DATA_DIR/harness.json. Reads at startup. Writes are atomic and validated. */
export class HarnessStore {
  private settings: HarnessSettings = DEFAULT_SETTINGS;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    if (!existsSync(filePath)) return;
    try {
      this.settings = validateSettings(JSON.parse(readFileSync(filePath, 'utf8')));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read ${filePath}: ${reason}`, { cause: error });
    }
  }

  get(): HarnessSettings {
    return this.settings;
  }

  update(input: unknown): Promise<HarnessSettings> {
    // `next` is computed inside the queue, so a second update builds on the first one.
    const run = async (): Promise<HarnessSettings> => {
      const next = validateSettings(input, this.settings);
      await writeFileAtomic(this.filePath, JSON.stringify(next, null, 2));
      this.settings = next;
      return next;
    };
    const result = this.writeQueue.then(run);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }
}
