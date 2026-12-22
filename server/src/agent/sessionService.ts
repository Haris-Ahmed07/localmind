import { EMPTY_SESSION, prefixFingerprint, reconcileSession, type Chat, type ChatMessage, type ChatStore, type SessionState } from '../chats.js';
import { calibrate, DEFAULT_NUM_CTX, estimateTokens, promptBudget } from '../context/budget.js';
import { messageCost, planCompaction } from '../context/compaction.js';
import { buildPrompt, systemText } from '../context/prompt.js';
import { summarizeTurns, withNoThink, type SummarizeCall } from '../context/summarizer.js';
import type { HarnessSettings } from '../harness/settings.js';
import { stripLeadingReasoning } from '../harness/text.js';
import type { Embedder } from '../knowledge/embed.js';
import type { MemoryStore } from '../memory/store.js';
import { tryEmbed } from './tools/knowledgeTools.js';
import { isPlainObject, type JsonObject, type PresetStore } from '../presets.js';
import type { Project, ProjectStore } from '../projects.js';

const BASE64_PREFIX = /^data:[^;]+;base64,/;
// A JSON summary of several turns needs room. 600 cut it off in the middle.
const SUMMARY_TOKENS = 1024;

export interface SessionDeps {
  chats: ChatStore;
  settings: () => HarnessSettings;
  presets: PresetStore;
  memory: MemoryStore;
  projects: ProjectStore;
  embed: Embedder;
  ollamaUrl: string;
}

export interface ContextInfo {
  numCtx: number;
  reservedOutput: number;
  budget: number;
  promptTokens: number;
  /** Prompt tokens as a share of the whole window. This is what the Chat page meter shows. */
  percentOfContext: number;
  percentOfBudget: number;
  compactAtPercent: number;
  charsPerToken: number | null;
  calibrated: boolean;
  summary: string;
  summarizedCount: number;
  compactions: number;
  messageCount: number;
  memories: string[];
}

export function sessionOf(chat: Chat): SessionState {
  return reconcileSession(chat.session ?? EMPTY_SESSION, chat.messages);
}

/** A stored message as the model sees it. Tool calls come back as assistant tool_calls plus tool messages. */
function toWire(message: ChatMessage): JsonObject[] {
  if (message.role !== 'assistant' || !message.toolCalls?.length) {
    return [{ role: message.role, content: message.content, ...(message.images?.length && { images: message.images.map((i) => i.replace(BASE64_PREFIX, '')) }) }];
  }
  return [
    { role: 'assistant', content: '', tool_calls: message.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.arguments } })) },
    ...message.toolCalls.map((c) => ({ role: 'tool', tool_name: c.name, content: c.result })),
    { role: 'assistant', content: message.content },
  ];
}

export function charsOf(messages: JsonObject[]): number {
  return messages.reduce<number>((sum, m) => sum + (typeof m.content === 'string' ? m.content.length : 0) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
}

function numberOption(options: JsonObject, key: string): number | null {
  const value = options[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export interface Window {
  numCtx: number;
  numPredict: number | null;
}

/** Request options win over the chat settings, then the project defaults, then the preset. */
export function windowFor(chat: Chat, model: string, presets: PresetStore, requestOptions: JsonObject = {}, projectOptions: JsonObject = {}): Window {
  const preset = presets.resolve(model)?.options ?? {};
  const chatOptions = chat.settings.options ?? {};
  const pick = (key: string): number | null => numberOption(requestOptions, key) ?? numberOption(chatOptions, key) ?? numberOption(projectOptions, key) ?? numberOption(preset, key);
  return { numCtx: pick('num_ctx') ?? DEFAULT_NUM_CTX, numPredict: pick('num_predict') };
}

function combinedInstructions(global: string, session: string): string {
  return [global.trim(), session.trim()].filter((part) => part !== '').join('\n\n');
}

export class SessionService {
  private readonly busy = new Set<string>();

  constructor(private readonly deps: SessionDeps) {}

  /** One run per session at a time. Returns false when the session is already busy. */
  lock(id: string): boolean {
    if (this.busy.has(id)) return false;
    this.busy.add(id);
    return true;
  }

  unlock(id: string): void {
    this.busy.delete(id);
  }

  projectOf(chat: Chat): Project | null {
    return this.deps.projects.find(chat.projectId);
  }

  /** The chat's own system text wins. Then the project role, then the model preset. The project text is read at each turn, so it stays the same until the user edits it. */
  systemPrompt(chat: Chat, model: string): string {
    const role = this.projectOf(chat)?.systemPrompt.trim();
    return chat.settings.system ?? (role || undefined) ?? this.deps.presets.resolve(model)?.system ?? '';
  }

  private fixedParts(chat: Chat, session: SessionState, model: string): Omit<Parameters<typeof systemText>[0], never> {
    return {
      system: this.systemPrompt(chat, model),
      instructions: combinedInstructions(this.deps.memory.instructions(), session.instructions),
      memories: session.memories ?? [],
      summary: session.summary,
    };
  }

  context(chat: Chat, model: string, requestOptions: JsonObject = {}, extraChars = 0): ContextInfo {
    const session = sessionOf(chat);
    const { numCtx, numPredict } = windowFor(chat, model, this.deps.presets, requestOptions, this.projectOf(chat)?.options);
    const budget = promptBudget(numCtx, numPredict);
    const open = chat.messages.slice(session.summarizedCount).flatMap(toWire);
    const chars = systemText(this.fixedParts(chat, session, model)).length + charsOf(open) + extraChars;
    const tokens = estimateTokens(chars, session.charsPerToken);
    const { compactAtPercent } = this.deps.settings().context;
    return {
      numCtx, reservedOutput: numCtx - budget, budget, promptTokens: tokens,
      percentOfContext: Math.round((tokens / numCtx) * 100),
      percentOfBudget: Math.round((tokens / budget) * 100),
      compactAtPercent, charsPerToken: session.charsPerToken, calibrated: session.charsPerToken !== null,
      summary: session.summary, summarizedCount: session.summarizedCount, compactions: session.compactions.length,
      messageCount: chat.messages.length, memories: session.memories ?? [],
    };
  }

  /** Top-k memories for a first message. By embedding when possible, newest first otherwise. A project id limits the search to that project. */
  async pickMemories(query: string, projectId?: string): Promise<string[]> {
    const k = this.deps.settings().context.topKMemories;
    if (k === 0) return [];
    const vector = await tryEmbed(this.deps.embed, query);
    const found = vector ? this.deps.memory.searchByVector(vector, k, projectId) : [];
    return (found.length > 0 ? found : this.deps.memory.recent(k, projectId)).map((m) => m.text);
  }

  summarizerModel(model: string): string {
    const { context, router } = this.deps.settings();
    return context.summarizerModel || router.fast || model;
  }

  private summarizeCall(model: string, signal?: AbortSignal): SummarizeCall {
    const summarizer = this.summarizerModel(model);
    return async (prompt) => {
      const response = await fetch(`${this.deps.ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: summarizer, stream: false, think: false, format: 'json',
          options: { temperature: 0, num_predict: SUMMARY_TOKENS },
          messages: [{ role: 'user', content: withNoThink(prompt, summarizer) }],
        }),
      });
      const data: unknown = await response.json();
      const message = isPlainObject(data) && isPlainObject(data.message) ? data.message : {};
      return typeof message.content === 'string' ? stripLeadingReasoning(message.content) : '';
    };
  }

  /** Folds the oldest messages into the summary. Only the prompt changes. The full history stays. */
  async fold(chat: Chat, model: string, count: number, signal?: AbortSignal): Promise<Chat> {
    const session = sessionOf(chat);
    const turns = chat.messages.slice(session.summarizedCount, session.summarizedCount + count).map((m) => ({ role: m.role, content: m.content }));
    const summary = await summarizeTurns(this.summarizeCall(model, signal), session.summary, turns);
    const summarizedCount = session.summarizedCount + count;
    const next: SessionState = {
      ...session,
      summary,
      summarizedCount,
      summaryFingerprint: prefixFingerprint(chat.messages, summarizedCount),
      compactions: [...session.compactions, { at: summarizedCount, createdAt: new Date().toISOString() }],
    };
    return { ...chat, session: next };
  }

  /** Compacts when the prompt passes compactAtPercent. Returns the chat and whether it compacted. */
  async compactIfNeeded(chat: Chat, model: string, requestOptions: JsonObject, extraChars: number, signal?: AbortSignal): Promise<{ chat: Chat; compacted: boolean }> {
    const session = sessionOf(chat);
    const settings = this.deps.settings().context;
    const info = this.context(chat, model, requestOptions, extraChars);
    const open = chat.messages.slice(session.summarizedCount);
    const costs = open.map((m) => messageCost(charsOf(toWire(m)), session.charsPerToken));
    const fixedChars = systemText(this.fixedParts(chat, session, model)).length + extraChars;
    const count = planCompaction({
      costs, fixedTokens: estimateTokens(fixedChars, session.charsPerToken), budget: info.budget,
      compactAtPercent: settings.compactAtPercent, keepRecentTurns: settings.keepRecentTurns,
    });
    if (count === null) return { chat, compacted: false };
    return { chat: await this.fold(chat, model, count, signal), compacted: true };
  }

  /** Manual compaction: folds everything except the last keepRecentTurns messages. */
  async compactNow(chat: Chat, model: string, signal?: AbortSignal): Promise<{ chat: Chat; compacted: boolean }> {
    const session = sessionOf(chat);
    const maxFold = chat.messages.length - session.summarizedCount - this.deps.settings().context.keepRecentTurns;
    if (maxFold < 1) return { chat, compacted: false };
    return { chat: await this.fold(chat, model, maxFold, signal), compacted: true };
  }

  /** The messages for the model: system block, then the messages that are not folded. */
  buildPrompt(chat: Chat, model: string): JsonObject[] {
    const session = sessionOf(chat);
    return buildPrompt({ ...this.fixedParts(chat, session, model), messages: chat.messages.slice(session.summarizedCount).flatMap(toWire) });
  }

  withCalibration(chat: Chat, promptChars: number, promptEvalCount: number | null): Chat {
    const session = sessionOf(chat);
    return { ...chat, session: { ...session, charsPerToken: calibrate(session.charsPerToken, promptChars, promptEvalCount) } };
  }
}
