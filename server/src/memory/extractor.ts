import { ChatNotFoundError, type ChatStore } from '../chats.js';
import { sessionOf } from '../agent/sessionService.js';
import { tryEmbed } from '../agent/tools/knowledgeTools.js';
import { readsExternalContent } from '../agent/tools/types.js';
import type { HarnessSettings } from '../harness/settings.js';
import type { RequestQueue } from '../harness/queue.js';
import { extractJson, stripThink } from '../harness/text.js';
import type { Embedder } from '../knowledge/embed.js';
import { isPlainObject } from '../presets.js';
import type { ProjectStore } from '../projects.js';
import { dedupeFacts } from './dedupe.js';
import { MAX_MEMORY_CHARS, type MemoryStore } from './store.js';

const MIN_TURNS = 2;
const MAX_FACTS = 10;
const MAX_TRANSCRIPT_CHARS = 8000;
const EXTRACT_TOKENS = 400;

const EXTRACT_INSTRUCTION = [
  'Read the conversation. List durable facts worth remembering for future conversations:',
  'user preferences, personal or project facts, decisions, names. Skip small talk and one-time details.',
  'Reply with a JSON array of short strings, for example ["User prefers Python"]. Reply [] when there is nothing.',
].join(' ');

/** Reads the facts out of a model answer. Reasoning blocks and text around the JSON are ignored. */
export function parseFacts(answer: string): string[] {
  const value = extractJson(stripThink(answer), 'array');
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length >= 3 && item.length <= MAX_MEMORY_CHARS)
    .slice(0, MAX_FACTS);
}

export interface ExtractorDeps {
  chats: ChatStore;
  settings: () => HarnessSettings;
  queue: RequestQueue;
  memory: MemoryStore;
  projects: ProjectStore;
  embed: Embedder;
  ollamaUrl: string;
}

/** After a session has been idle, the fast model extracts durable facts. New facts are deduped before they are saved. */
export class MemoryExtractor {
  private readonly timers = new Map<string, NodeJS.Timeout>();

  constructor(private readonly deps: ExtractorDeps) {}

  /** Call after each reply. The extraction runs when no new reply comes for memoryIdleS seconds. */
  touch(sessionId: string): void {
    const { autoMemory, memoryIdleS } = this.deps.settings().context;
    if (!autoMemory) return;
    clearTimeout(this.timers.get(sessionId));
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      void this.run(sessionId).catch((error: unknown) => console.warn('Memory extraction failed:', error instanceof Error ? error.message : error));
    }, memoryIdleS * 1000);
    timer.unref();
    this.timers.set(sessionId, timer);
  }

  private async ask(model: string, transcript: string, release: () => void): Promise<string> {
    try {
      const response = await fetch(`${this.deps.ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, think: false, options: { temperature: 0, num_predict: EXTRACT_TOKENS },
          messages: [{ role: 'system', content: EXTRACT_INSTRUCTION }, { role: 'user', content: transcript }],
        }),
      });
      const data: unknown = await response.json();
      const message = isPlainObject(data) && isPlainObject(data.message) ? data.message : {};
      return typeof message.content === 'string' ? message.content : '';
    } finally {
      release();
    }
  }

  private async markDone(sessionId: string, count: number): Promise<void> {
    await this.deps.chats.mutate(sessionId, (latest) => ({ ...latest, session: { ...sessionOf(latest), extractedUpTo: count } }));
  }

  async run(sessionId: string): Promise<number> {
    const { settings, chats, queue, memory, embed, projects } = this.deps;
    let chat;
    try {
      chat = await chats.get(sessionId);
    } catch (error) {
      if (error instanceof ChatNotFoundError) return 0;
      throw error;
    }
    const session = sessionOf(chat);
    const project = projects.find(chat.projectId);
    const fresh = chat.messages.slice(session.extractedUpTo);
    const model = settings().context.summarizerModel || settings().router.fast || chat.model;
    if (fresh.length < MIN_TURNS || model === '') return 0;
    const transcript = fresh.map((m) => `${m.role.toUpperCase()}: ${m.content}`).join('\n\n').slice(-MAX_TRANSCRIPT_CHARS);

    // A project with the memory scope "off" saves nothing from its chats.
    if (project?.memoryScope === 'off') return 0;
    // Web, MCP and fetch results are untrusted. Like memory_save, the extractor skips these turns.
    if (fresh.some((m) => m.toolCalls?.some((call) => readsExternalContent(call.name)))) {
      await this.markDone(sessionId, chat.messages.length);
      return 0;
    }
    const slot = await queue.acquire({ priority: 'background', model, path: 'memory/extract' });
    const answer = await this.ask(model, transcript, slot.release);
    const facts = await Promise.all(parseFacts(answer).map(async (text) => ({ text, vector: await tryEmbed(embed, text) })));
    const accepted = dedupeFacts(facts, memory.withVectors());
    for (const fact of accepted) await memory.add(fact.text, fact.vector ?? undefined, { source: 'auto', sessionId, ...(project?.memoryScope === 'project' && { projectId: project.id }) });
    await this.markDone(sessionId, chat.messages.length);
    return accepted.length;
  }
}
