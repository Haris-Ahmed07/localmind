import { ollamaPost } from '../ollama.js';
import { isPlainObject } from '../presets.js';

const TTL_MS = 10 * 60 * 1000;
const MODEL_MANAGEMENT_PATHS = new Set(['/api/pull', '/api/delete', '/api/copy', '/api/create']);

/** none: no thinking capability. optional: the template can switch thinking off. always: it cannot. */
export type ThinkingMode = 'none' | 'optional' | 'always';

export interface ModelShow {
  capabilities: string[];
  template: string;
}

export interface ModelInfo {
  capabilities: string[];
  thinkingMode: ThinkingMode;
}

export type ShowFn = (model: string) => Promise<ModelShow | null>;

interface Entry extends ModelInfo {
  expiresAt: number;
}

// Signs that a chat template has a path that turns thinking off.
const DISABLE_THINK_SIGNS = [
  /<think>(?:\s|\\n)*<\/think>/, // an empty think block, written as a prefill
  /enable_thinking/,
  /\bnot\s+\$?\.Think\b/,
  /\beq\s+\$?\.Think\s+false\b/,
  /\bne\s+\$?\.Think\s+true\b/,
];

/** Reads the capability list and the chat template of a model. */
export function classifyThinking(capabilities: readonly string[], template: string): ThinkingMode {
  if (!capabilities.includes('thinking')) return 'none';
  // Without a template nothing proves that thinking cannot be switched off. The request then goes on unchanged.
  if (template.trim() === '') return 'optional';
  return DISABLE_THINK_SIGNS.some((sign) => sign.test(template)) ? 'optional' : 'always';
}

export function showCapabilities(ollamaUrl: string): ShowFn {
  return async (model) => {
    const show = await ollamaPost(ollamaUrl, '/api/show', { model });
    if (!show) return null;
    const capabilities = Array.isArray(show.capabilities) ? show.capabilities.filter((item): item is string => typeof item === 'string') : [];
    return { capabilities, template: typeof show.template === 'string' ? show.template : '' };
  };
}

/** Model capabilities from /api/show, cached for 10 minutes. A turbo alias uses the capabilities of its Ollama model. */
export class CapabilityCache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly show: ShowFn,
    private readonly resolveName: (model: string) => string = (model) => model,
    private readonly now: () => number = Date.now,
  ) {}

  /** Null when the lookup failed. The caller then fails open. Failures are not cached. */
  async getInfo(model: string): Promise<ModelInfo | null> {
    const name = this.resolveName(model);
    const cached = this.entries.get(name);
    if (cached && cached.expiresAt > this.now()) return cached;
    const show = await this.show(name).catch(() => null);
    if (show === null) return null;
    const entry: Entry = {
      capabilities: show.capabilities,
      thinkingMode: classifyThinking(show.capabilities, show.template),
      expiresAt: this.now() + TTL_MS,
    };
    this.entries.set(name, entry);
    return entry;
  }

  async get(model: string): Promise<string[] | null> {
    return (await this.getInfo(model))?.capabilities ?? null;
  }

  invalidate(model: string): void {
    this.entries.delete(this.resolveName(model));
    this.entries.delete(model);
  }

  invalidateAll(): void {
    this.entries.clear();
  }
}

export function isModelManagementPath(path: string): boolean {
  return MODEL_MANAGEMENT_PATHS.has(path);
}

/** Model names that a pull, delete, copy or create request changes. */
export function changedModels(body: unknown): string[] {
  if (!isPlainObject(body)) return [];
  return [body.model, body.name, body.source, body.destination].filter((value): value is string => typeof value === 'string');
}
