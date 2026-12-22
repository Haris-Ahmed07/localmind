import { ApiError, apiJson, postJson, streamNdjson } from './api.js';
import { initStream, parseChunk, reduceStream, readStats, type ChatStats } from './streamState.js';
import type { ChatMessage, PsModel } from './types.js';

export type { ChatStats };

/** Who asks. The server queue serves interactive requests first and background work last. */
export type Priority = 'interactive' | 'normal' | 'background';

export interface CallOptions {
  priority?: Priority;
  /** False when the model has no thinking capability. The request then carries no think field. */
  thinking?: boolean;
  /** Another endpoint with the same Ollama format, for example the agent endpoint. */
  path?: string;
}

const NS_PER_SECOND = 1e9;
const NS_PER_MS = 1e6;

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  stream: boolean;
  options?: Record<string, unknown>;
  keep_alive?: string | number;
  think?: boolean;
  format?: string;
}

export interface ChatResult {
  content: string;
  thinking: string;
  stats: ChatStats;
  ttftMs: number | null;
}

export interface ChatHandlers {
  onContent?: (text: string) => void;
  onThinking?: (text: string) => void;
}

export const tokensPerSecond = (count: number | null, durationNs: number | null): number | null =>
  count !== null && durationNs !== null && durationNs > 0 ? count / (durationNs / NS_PER_SECOND) : null;

export const nsToMs = (ns: number | null): number | null => (ns === null ? null : ns / NS_PER_MS);

export async function chat(request: ChatRequest, signal: AbortSignal, handlers: ChatHandlers = {}, call: CallOptions = {}): Promise<ChatResult> {
  const startedAt = performance.now();
  let state = initStream(startedAt);
  const apply = (value: unknown): void => {
    const chunk = parseChunk(value);
    state = reduceStream(state, chunk, performance.now());
    if (chunk.content) handlers.onContent?.(chunk.content);
    if (chunk.thinking) handlers.onThinking?.(chunk.thinking);
  };
  const headers = call.priority ? { 'x-priority': call.priority } : undefined;
  const path = call.path ?? '/api/chat';
  if (request.stream) await streamNdjson(path, request, signal, apply, headers);
  else apply(await postJson<unknown>(path, request, signal, headers));
  return {
    content: state.content,
    thinking: state.thinking,
    stats: state.stats ?? readStats({}),
    ttftMs: state.firstTokenAt === null ? null : state.firstTokenAt - startedAt,
  };
}

function rejectsThink(error: unknown): boolean {
  return error instanceof ApiError && error.status === 400 && /think/i.test(error.message);
}

/** Sends think:false, but only to a model that can think. If the model rejects "think", it retries without it. */
export async function chatWithoutThinking(request: ChatRequest, signal: AbortSignal, handlers?: ChatHandlers, call?: CallOptions): Promise<ChatResult> {
  if (call?.thinking === false) return chat(request, signal, handlers, call);
  try {
    return await chat({ ...request, think: false }, signal, handlers, call);
  } catch (error) {
    if (!rejectsThink(error)) throw error;
    return chat(request, signal, handlers, call);
  }
}

/** True when /api/show lists the "thinking" capability. A failed lookup counts as false, so no think field is sent. */
export async function modelCanThink(model: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const show = await postJson<{ capabilities?: string[] }>('/api/show', { model }, signal);
    return show.capabilities?.includes('thinking') ?? false;
  } catch {
    return false;
  }
}

export function loadedModels(signal?: AbortSignal): Promise<PsModel[]> {
  return apiJson<{ models: PsModel[] }>('/api/ps', undefined, signal).then((data) => data.models ?? []);
}

async function unloadModel(model: string, signal?: AbortSignal): Promise<void> {
  await postJson('/api/generate', { model, keep_alive: 0 }, signal);
}

export async function unloadAllExcept(keep: string | null, signal?: AbortSignal): Promise<void> {
  const loaded = await loadedModels(signal);
  await Promise.all(loaded.filter((m) => m.name !== keep).map((m) => unloadModel(m.name, signal)));
}
