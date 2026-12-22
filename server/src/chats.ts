import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './atomicFile.js';
import { HttpError } from './errors.js';
import type { SourceRef } from './knowledge/autoKnowledge.js';
import { isPlainObject, type JsonObject } from './presets.js';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ToolCallRecord {
  name: string;
  arguments: JsonObject;
  result: string;
  ok: boolean;
}

/** An answer of another model to the same question. The chosen answer keeps these next to it. */
export interface ChatAlternative {
  model: string;
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  stats?: JsonObject;
  toolCalls?: ToolCallRecord[];
  sources?: SourceRef[];
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  images?: string[];
  stats?: JsonObject;
  /** Tools the assistant used before this answer. */
  toolCalls?: ToolCallRecord[];
  /** Knowledge sources that the server added to the prompt of this answer (auto knowledge). */
  sources?: SourceRef[];
  /** Answers of the other models of a compare turn. */
  alternatives?: ChatAlternative[];
  createdAt: string;
}

/** A file that the user uploaded into this session. The file itself is in the knowledge base. */
export interface AttachedDoc {
  docId: string;
  collection: string;
  name: string;
  uploadedAt: string;
}

/** Server side context state of a chat that works as a session. The full history stays in `messages`. */
export interface SessionState {
  summary: string;
  /** The first N messages are folded into `summary`. Only the prompt is compacted. */
  summarizedCount: number;
  compactions: Array<{ at: number; createdAt: string }>;
  /** Hash of the folded messages. A delete or edit inside the summarized range changes it, and the summary is dropped. */
  summaryFingerprint: string;
  charsPerToken: number | null;
  /** Memories chosen at the start of the session. They stay fixed so the prompt prefix stays stable. */
  memories: string[] | null;
  instructions: string;
  /** Messages before this index were already used for memory extraction. */
  extractedUpTo: number;
  /** Files uploaded in this session. Old sessions have no list. */
  attachedDocs?: AttachedDoc[];
}

export const EMPTY_SESSION: SessionState = { summary: '', summarizedCount: 0, compactions: [], summaryFingerprint: '', charsPerToken: null, memories: null, instructions: '', extractedUpTo: 0 };

/** Fingerprint of the first `count` messages: creation time and full content of each. */
export function prefixFingerprint(messages: readonly ChatMessage[], count: number): string {
  const hash = createHash('sha256');
  for (const message of messages.slice(0, count)) hash.update(`${message.createdAt}\0${message.content.length}\0${message.content}\0`);
  return hash.digest('hex');
}

/** Drops a summary whose folded messages were deleted or edited. The next turn compacts again. */
export function reconcileSession(session: SessionState, messages: readonly ChatMessage[]): SessionState {
  const extractedUpTo = Math.min(session.extractedUpTo, messages.length);
  const intact = session.summarizedCount === 0
    ? session.summary === ''
    : session.summarizedCount <= messages.length && session.summaryFingerprint === prefixFingerprint(messages, session.summarizedCount);
  if (intact) return extractedUpTo === session.extractedUpTo ? session : { ...session, extractedUpTo };
  return { ...session, summary: '', summarizedCount: 0, compactions: [], summaryFingerprint: '', extractedUpTo };
}

export interface ChatSettings {
  system?: string;
  options?: JsonObject;
  keep_alive?: string | number;
  think?: boolean;
}

export interface Chat {
  id: string;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
  settings: ChatSettings;
  messages: ChatMessage[];
  session?: SessionState;
  /** The project that gives this chat its role. Only the project routes change it. */
  projectId?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  model: string;
  updatedAt: string;
  messageCount: number;
  projectId?: string;
}

export type ChatInput = Pick<Chat, 'title' | 'model' | 'settings' | 'messages'>;

export const MAX_CHAT_BYTES = 20 * 1024 * 1024;
const MAX_TITLE_LENGTH = 200;
const MAX_MODEL_LENGTH = 200;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ALTERNATIVES = 2;
const ROLES: readonly string[] = ['user', 'assistant', 'system'];
/** A list filter value: only the chats that are in no project. */
export const NO_PROJECT = 'none';

export class ChatValidationError extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

export class ChatNotFoundError extends HttpError {
  constructor(message: string) {
    super(404, message);
  }
}

export function isChatId(id: unknown): id is string {
  return typeof id === 'string' && UUID_PATTERN.test(id);
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new ChatValidationError(`"${field}" must be a string up to ${max} characters`);
  return value;
}

function parseToolCalls(raw: unknown): ToolCallRecord[] {
  if (!Array.isArray(raw)) throw new ChatValidationError('"toolCalls" must be an array');
  return raw.map((item) => {
    if (!isPlainObject(item) || typeof item.name !== 'string' || typeof item.result !== 'string' || !isPlainObject(item.arguments)) {
      throw new ChatValidationError('Each tool call needs "name", "arguments" and "result"');
    }
    return { name: item.name, arguments: item.arguments, result: item.result, ok: item.ok !== false };
  });
}

function isSourceRef(item: unknown): item is SourceRef {
  return isPlainObject(item) && typeof item.n === 'number' && typeof item.collection === 'string' && typeof item.docId === 'string' && typeof item.name === 'string'
    && (item.chunk === null || typeof item.chunk === 'number') && typeof item.score === 'number';
}

function parseAlternative(raw: unknown): ChatAlternative {
  if (!isPlainObject(raw) || typeof raw.model !== 'string' || typeof raw.content !== 'string') throw new ChatValidationError('Each alternative needs "model" and "content"');
  const alternative: ChatAlternative = { model: text(raw.model, 'alternative model', MAX_MODEL_LENGTH), content: raw.content };
  if (raw.thinking !== undefined) alternative.thinking = text(raw.thinking, 'alternative thinking', MAX_CHAT_BYTES);
  if (typeof raw.thinkingSeconds === 'number' && Number.isFinite(raw.thinkingSeconds)) alternative.thinkingSeconds = raw.thinkingSeconds;
  if (raw.stats !== undefined) {
    if (!isPlainObject(raw.stats)) throw new ChatValidationError('"stats" must be an object');
    alternative.stats = raw.stats;
  }
  if (raw.toolCalls !== undefined) alternative.toolCalls = parseToolCalls(raw.toolCalls);
  if (Array.isArray(raw.sources)) {
    const sources = raw.sources.filter(isSourceRef);
    if (sources.length > 0) alternative.sources = sources;
  }
  return alternative;
}

function parseAlternatives(raw: unknown): ChatAlternative[] {
  if (!Array.isArray(raw) || raw.length > MAX_ALTERNATIVES) throw new ChatValidationError(`"alternatives" must be an array of up to ${MAX_ALTERNATIVES} answers`);
  return raw.map(parseAlternative);
}

function parseMessage(raw: unknown, now: string): ChatMessage {
  if (!isPlainObject(raw)) throw new ChatValidationError('Each message must be an object');
  if (typeof raw.role !== 'string' || !ROLES.includes(raw.role)) throw new ChatValidationError('Message role must be user, assistant or system');
  if (typeof raw.content !== 'string') throw new ChatValidationError('Message content must be a string');
  const message: ChatMessage = {
    role: raw.role as ChatRole,
    content: raw.content,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
  };
  if (raw.thinking !== undefined) message.thinking = text(raw.thinking, 'thinking', MAX_CHAT_BYTES);
  if (raw.images !== undefined) {
    if (!Array.isArray(raw.images) || !raw.images.every((image) => typeof image === 'string')) {
      throw new ChatValidationError('"images" must be an array of strings');
    }
    message.images = raw.images as string[];
  }
  if (raw.stats !== undefined) {
    if (!isPlainObject(raw.stats)) throw new ChatValidationError('"stats" must be an object');
    message.stats = raw.stats;
  }
  if (typeof raw.thinkingSeconds === 'number' && Number.isFinite(raw.thinkingSeconds)) message.thinkingSeconds = raw.thinkingSeconds;
  if (raw.toolCalls !== undefined) message.toolCalls = parseToolCalls(raw.toolCalls);
  // The page saves the whole history, so the sources of earlier answers must survive the round trip.
  if (Array.isArray(raw.sources)) {
    const sources = raw.sources.filter(isSourceRef);
    if (sources.length > 0) message.sources = sources;
  }
  if (raw.alternatives !== undefined) {
    const alternatives = parseAlternatives(raw.alternatives);
    if (alternatives.length > 0) message.alternatives = alternatives;
  }
  return message;
}

function parseSettings(raw: unknown): ChatSettings {
  if (raw === undefined) return {};
  if (!isPlainObject(raw)) throw new ChatValidationError('"settings" must be an object');
  const settings: ChatSettings = {};
  if (raw.system !== undefined) settings.system = text(raw.system, 'settings.system', MAX_CHAT_BYTES);
  if (raw.options !== undefined) {
    if (!isPlainObject(raw.options)) throw new ChatValidationError('"settings.options" must be an object');
    settings.options = raw.options;
  }
  if (raw.keep_alive !== undefined) {
    if (typeof raw.keep_alive !== 'string' && typeof raw.keep_alive !== 'number') throw new ChatValidationError('"settings.keep_alive" must be a string or number');
    settings.keep_alive = raw.keep_alive;
  }
  if (raw.think !== undefined) {
    if (typeof raw.think !== 'boolean') throw new ChatValidationError('"settings.think" must be a boolean');
    settings.think = raw.think;
  }
  return settings;
}

export function parseChatInput(raw: unknown, now = new Date().toISOString()): ChatInput {
  if (!isPlainObject(raw)) throw new ChatValidationError('Chat must be a JSON object');
  if (!Array.isArray(raw.messages)) throw new ChatValidationError('"messages" must be an array');
  return {
    title: text(raw.title ?? 'New chat', 'title', MAX_TITLE_LENGTH),
    model: text(raw.model, 'model', MAX_MODEL_LENGTH),
    settings: parseSettings(raw.settings),
    messages: raw.messages.map((message) => parseMessage(message, now)),
  };
}

/** The optional "projectId" of a create request. The caller checks that the project exists. */
export function parseProjectId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isChatId(raw)) throw new ChatValidationError('"projectId" must be a project id (UUID)');
  return raw;
}

function summarize(chat: Chat): ChatSummary {
  return {
    id: chat.id, title: chat.title, model: chat.model, updatedAt: chat.updatedAt, messageCount: chat.messages.length,
    ...(chat.projectId && { projectId: chat.projectId }),
  };
}

function messageText(chat: Chat): string {
  return [chat.title, ...chat.messages.map((m) => m.content)].join('\n').toLowerCase();
}

export function chatToMarkdown(chat: Chat): string {
  const parts = [`# ${chat.title}`, '', `Model: ${chat.model}  `, `Updated: ${chat.updatedAt}`, ''];
  if (chat.settings.system) parts.push('## System', '', chat.settings.system, '');
  for (const message of chat.messages) {
    parts.push(`## ${message.role === 'user' ? 'User' : message.role === 'assistant' ? 'Assistant' : 'System'}`, '');
    if (message.thinking) parts.push('<details><summary>Thinking</summary>', '', message.thinking, '', '</details>', '');
    parts.push(message.content, '');
  }
  return parts.join('\n');
}

export class ChatStore {
  private readonly index = new Map<string, ChatSummary>();
  private readonly tails = new Map<string, Promise<void>>();

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const file of readdirSync(dir)) {
      const id = file.replace(/\.json$/, '');
      if (!file.endsWith('.json') || !isChatId(id)) continue;
      try {
        this.index.set(id, summarize(JSON.parse(readFileSync(path.join(dir, file), 'utf8')) as Chat));
      } catch (error) {
        console.warn(`Skipping unreadable chat file ${file}:`, error instanceof Error ? error.message : error);
      }
    }
  }

  /** One operation per chat id at a time. A save can never bring back a chat that was removed, and two saves never lose each other. */
  private async locked<T>(id: string, work: () => Promise<T>): Promise<T> {
    const run = (this.tails.get(id) ?? Promise.resolve()).then(work);
    const tail = run.then(() => undefined, () => undefined);
    this.tails.set(id, tail);
    try {
      return await run;
    } finally {
      if (this.tails.get(id) === tail) this.tails.delete(id);
    }
  }

  private fileFor(id: string): string {
    if (!isChatId(id)) throw new ChatValidationError('Chat id must be a UUID');
    return path.join(this.dir, `${id}.json`);
  }

  private async save(chat: Chat): Promise<Chat> {
    const content = JSON.stringify(chat);
    if (Buffer.byteLength(content) > MAX_CHAT_BYTES) {
      throw new ChatValidationError(`Chat is larger than ${MAX_CHAT_BYTES / 1024 / 1024} MB`);
    }
    await writeFileAtomic(this.fileFor(chat.id), content);
    this.index.set(chat.id, summarize(chat));
    return chat;
  }

  async get(id: string): Promise<Chat> {
    const file = this.fileFor(id);
    if (!this.index.has(id)) throw new ChatNotFoundError(`Chat ${id} not found`);
    return JSON.parse(await readFile(file, 'utf8')) as Chat;
  }

  create(input: ChatInput, projectId?: string): Promise<Chat> {
    const now = new Date().toISOString();
    return this.save({ id: randomUUID(), createdAt: now, updatedAt: now, ...input, ...(projectId && { projectId }) });
  }

  async update(id: string, input: ChatInput): Promise<Chat> {
    this.fileFor(id);
    return this.locked(id, async () => {
      const old = await this.get(id);
      // The page saves only what it knows. The session state and the project belong to the server and stay.
      return this.save({
        ...input, id, createdAt: old.createdAt, updatedAt: new Date().toISOString(),
        ...(old.session && { session: reconcileSession(old.session, input.messages) }),
        ...(old.projectId && { projectId: old.projectId }),
      });
    });
  }

  /** Reads, changes and saves one chat under the per-id lock, so two writers never lose each other. */
  async mutate(id: string, change: (chat: Chat) => Chat): Promise<Chat> {
    this.fileFor(id);
    return this.locked(id, async () => {
      const next = change(await this.get(id));
      return this.save({ ...next, id, updatedAt: new Date().toISOString() });
    });
  }

  /** Saves a chat that the server changed itself (session replies, summaries). A removed chat stays removed. */
  async persist(chat: Chat): Promise<Chat> {
    this.fileFor(chat.id);
    return this.locked(chat.id, async () => {
      if (!this.index.has(chat.id)) throw new ChatNotFoundError(`Chat ${chat.id} not found`);
      return this.save({ ...chat, updatedAt: new Date().toISOString() });
    });
  }

  /** Puts the chat in a project, or takes it out with null. The caller checks that the project exists. */
  setProject(id: string, projectId: string | null): Promise<Chat> {
    return this.mutate(id, (chat) => {
      const next = { ...chat };
      if (projectId === null) delete next.projectId;
      else next.projectId = projectId;
      return next;
    });
  }

  /** Ids of the chats in one project. */
  idsInProject(projectId: string): string[] {
    return [...this.index.values()].filter((summary) => summary.projectId === projectId).map((summary) => summary.id);
  }

  async rename(id: string, title: string): Promise<Chat> {
    this.fileFor(id);
    return this.locked(id, async () => {
      const old = await this.get(id);
      return this.save({ ...old, title: text(title, 'title', MAX_TITLE_LENGTH) });
    });
  }

  async remove(id: string): Promise<void> {
    const file = this.fileFor(id);
    return this.locked(id, async () => {
      if (!this.index.delete(id)) throw new ChatNotFoundError(`Chat ${id} not found`);
      await rm(file, { force: true });
    });
  }

  async removeAll(): Promise<number> {
    const ids = [...this.index.keys()];
    await Promise.all(ids.map((id) => this.remove(id)));
    return ids.length;
  }

  /**
   * Newest first. A query matches the title and the message text. `project` is a project id, or NO_PROJECT.
   * `exists` tells which project ids are real: a chat that points to a missing project counts as "none".
   */
  async list(query: string, limit: number, offset: number, project?: string, exists: (projectId: string) => boolean = () => true): Promise<{ total: number; items: ChatSummary[] }> {
    const needle = query.trim().toLowerCase();
    const effective = (summary: ChatSummary): string | undefined => (summary.projectId !== undefined && exists(summary.projectId) ? summary.projectId : undefined);
    let matches = [...this.index.values()]
      .filter((summary) => project === undefined || (project === NO_PROJECT ? effective(summary) === undefined : effective(summary) === project))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (needle) {
      const keep = await Promise.all(
        matches.map(async (summary) => summary.title.toLowerCase().includes(needle) || messageText(await this.get(summary.id)).includes(needle)),
      );
      matches = matches.filter((_summary, position) => keep[position]);
    }
    const items = matches.slice(offset, offset + limit).map((summary): ChatSummary => {
      if (effective(summary) === summary.projectId) return summary;
      return { id: summary.id, title: summary.title, model: summary.model, updatedAt: summary.updatedAt, messageCount: summary.messageCount };
    });
    return { total: matches.length, items };
  }
}

