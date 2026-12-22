import { useEffect, useState } from 'react';
import { apiJson, postJson } from '../lib/api.js';
import { moeLabel, parseModelInsight } from '../lib/insight.js';
import { classifyThinking, type ThinkingMode } from '../lib/thinkingMode.js';
import type { PsModel, ShowResponse, TagModel } from '../lib/types.js';

export interface ModelEntry {
  name: string;
  size: number;
  loaded: boolean;
  moe: string | null;
  /** True when the model has any thinking mode (optional or always). */
  thinking: boolean;
  thinkingMode: ThinkingMode;
  vision: boolean;
  tools: boolean;
  contextLength: number | null;
}

export interface ModelsState {
  models: ModelEntry[];
  error: string | null;
  loading: boolean;
}

/** An embedding model cannot chat. Ollama lists it with the capability "embedding" and no "completion". */
export function isEmbeddingOnly(capabilities: readonly string[]): boolean {
  return capabilities.includes('embedding') && !capabilities.includes('completion');
}

/** Resolves to null for an embedding model, which has no place in a chat model list. */
async function describe(tag: TagModel, loaded: Set<string>, signal: AbortSignal): Promise<ModelEntry | null> {
  const base = { name: tag.name, size: tag.size, loaded: loaded.has(tag.name) };
  try {
    const show = await postJson<ShowResponse>('/api/show', { model: tag.name }, signal);
    const insight = parseModelInsight(show.model_info);
    const capabilities = show.capabilities ?? [];
    if (isEmbeddingOnly(capabilities)) return null;
    const thinkingMode = classifyThinking(capabilities, show.template ?? '');
    return {
      ...base,
      moe: moeLabel(insight),
      thinking: thinkingMode !== 'none',
      thinkingMode,
      vision: capabilities.includes('vision'),
      tools: capabilities.includes('tools'),
      contextLength: insight.contextLength,
    };
  } catch {
    // One broken model must not hide the others. It gets no extra features.
    return { ...base, moe: null, thinking: false, thinkingMode: 'none', vision: false, tools: false, contextLength: null };
  }
}

/** Models with their capabilities (thinking, vision) and whether they are loaded now. */
export function useModels(): ModelsState {
  const [state, setState] = useState<ModelsState>({ models: [], error: null, loading: true });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      const [tags, ps] = await Promise.all([
        apiJson<{ models: TagModel[] }>('/api/tags', undefined, signal),
        apiJson<{ models: PsModel[] }>('/api/ps', undefined, signal),
      ]);
      const loaded = new Set((ps.models ?? []).map((m) => m.name));
      const described = await Promise.all((tags.models ?? []).map((tag) => describe(tag, loaded, signal)));
      const models = described.filter((entry): entry is ModelEntry => entry !== null);
      setState({ models, error: null, loading: false });
    })().catch((error: unknown) => {
      if (!signal.aborted) setState({ models: [], error: error instanceof Error ? error.message : String(error), loading: false });
    });
    return () => controller.abort();
  }, []);

  return state;
}
