import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { AtomicJson } from './atomicJson.js';
import { isChatId } from './chats.js';
import { HttpError } from './errors.js';
import { isPlainObject } from './presets.js';

export interface SavedPrompt {
  id: string;
  name: string;
  /** The slash command with its "/", for example "/summarize". */
  command: string;
  /** May hold {{selection}} (the text that the user selected) and {{input}} (where the cursor goes). */
  text: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

/** What a client may set. The id and the times belong to the server. */
export type PromptInput = Omit<SavedPrompt, 'id' | 'createdAt' | 'updatedAt'>;

const MAX_PROMPTS = 200;
const MAX_PROMPT_TEXT_CHARS = 20_000;
/** Commands of the chat itself. A saved prompt cannot take them. */
const BUILT_IN_COMMANDS: readonly string[] = ['/compact'];
const MAX_NAME_CHARS = 80;
const MAX_TAGS = 10;
const MAX_TAG_CHARS = 30;
const COMMAND_PATTERN = /^\/[a-z0-9][a-z0-9_-]{0,31}$/;

export class PromptValidationError extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

class PromptNotFoundError extends HttpError {
  constructor(id: string) {
    super(404, `Prompt ${id} not found`);
  }
}

function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new PromptValidationError(`"${field}" must be a non-empty string up to ${max} characters`);
  }
  return value;
}

/** "Summarize" and "/Summarize" both give "/summarize". */
export function normalizeCommand(value: unknown): string {
  const raw = requiredText(value, 'command', MAX_NAME_CHARS).trim().toLowerCase();
  const command = raw.startsWith('/') ? raw : `/${raw}`;
  if (!COMMAND_PATTERN.test(command)) throw new PromptValidationError('"command" must be a "/" and 1 to 32 letters, digits, "-" or "_"');
  if (BUILT_IN_COMMANDS.includes(command)) throw new PromptValidationError(`"${command}" is a built-in command`);
  return command;
}

function parseTags(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_TAGS) throw new PromptValidationError(`"tags" must be a list of up to ${MAX_TAGS} words`);
  const tags = raw.map((tag) => {
    if (typeof tag !== 'string' || tag.trim() === '' || tag.trim().length > MAX_TAG_CHARS) throw new PromptValidationError(`Each tag must be a non-empty string up to ${MAX_TAG_CHARS} characters`);
    return tag.trim().toLowerCase();
  });
  return [...new Set(tags)];
}

export function parsePromptInput(raw: unknown): PromptInput {
  if (!isPlainObject(raw)) throw new PromptValidationError('Prompt must be a JSON object');
  return {
    name: requiredText(raw.name, 'name', MAX_NAME_CHARS).trim(),
    command: normalizeCommand(raw.command),
    text: requiredText(raw.text, 'text', MAX_PROMPT_TEXT_CHARS),
    tags: parseTags(raw.tags),
  };
}

function parseStoredPrompt(id: string, raw: unknown): SavedPrompt {
  const shown: string = id;
  if (!isChatId(id)) throw new PromptValidationError(`Prompt id "${shown.slice(0, 40)}" is not a UUID`);
  if (!isPlainObject(raw)) throw new PromptValidationError(`Prompt ${id} must be a JSON object`);
  if (raw.id !== id) throw new PromptValidationError(`Prompt ${id} has a different "id" inside`);
  if (typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') throw new PromptValidationError(`Prompt ${id} needs "createdAt" and "updatedAt"`);
  return { ...parsePromptInput(raw), id, createdAt: raw.createdAt, updatedAt: raw.updatedAt };
}

/** The file is an object that maps the prompt id to the prompt. A restore with the merge mode needs that shape. */
export function parsePromptMap(raw: unknown): Map<string, SavedPrompt> {
  if (!isPlainObject(raw)) throw new PromptValidationError('prompts file must hold a JSON object');
  const entries = Object.entries(raw);
  if (entries.length > MAX_PROMPTS) throw new PromptValidationError(`prompts file holds more than ${MAX_PROMPTS} prompts`);
  return new Map(entries.map(([id, value]) => [id, parseStoredPrompt(id, value)]));
}

const STARTER_TIME = '2026-01-01T00:00:00.000Z';
const starter = (n: number, name: string, command: string, text: string, tags: string[]): SavedPrompt => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, name, command, text, tags, createdAt: STARTER_TIME, updatedAt: STARTER_TIME,
});

/** The prompts of a new install. They stay in memory until the first change writes the file. */
export const STARTER_PROMPTS: readonly SavedPrompt[] = [
  starter(1, 'Summarize', '/summarize', 'Summarize the text below in a short paragraph. Keep the key facts.\n\n{{selection}}{{input}}', ['writing']),
  starter(2, 'Translate to Urdu', '/urdu', 'Translate the text below to Urdu. Keep the meaning and the tone. Reply with the translation only.\n\n{{selection}}{{input}}', ['translate']),
  starter(3, 'Explain code', '/explain', 'Explain what this code does, step by step. Use simple words.\n\n```\n{{selection}}{{input}}\n```', ['code']),
  starter(4, 'Fix grammar', '/grammar', 'Fix the grammar and spelling of the text below. Do not change the meaning. Reply with the corrected text only.\n\n{{selection}}{{input}}', ['writing']),
  starter(5, 'Write an email', '/email', 'Write a short, polite email about this:\n\n{{input}}\n\nGive a subject line and the body.', ['writing', 'email']),
  starter(6, 'Make bullet points', '/bullets', 'Turn the text below into short bullet points.\n\n{{selection}}{{input}}', ['writing']),
];

/** DATA_DIR/prompts.json. Every change runs one after another on the newest state, so two writers never lose each other. */
export class PromptStore {
  private prompts = new Map<string, SavedPrompt>();
  private tail: Promise<void> = Promise.resolve();
  private readonly file: AtomicJson;

  constructor(filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.file = new AtomicJson(filePath);
    const raw = this.file.read();
    this.prompts = raw === null ? new Map(STARTER_PROMPTS.map((prompt) => [prompt.id, prompt])) : parsePromptMap(raw);
  }

  /** By name, A to Z. */
  list(): SavedPrompt[] {
    return [...this.prompts.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work);
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }

  private async commit(next: Map<string, SavedPrompt>): Promise<void> {
    await this.file.write(Object.fromEntries(next));
    this.prompts = next;
  }

  /** Two prompts with one command would be a trap in the slash menu. */
  private checkCommand(command: string, ownId: string | null): void {
    const taken = [...this.prompts.values()].some((prompt) => prompt.command === command && prompt.id !== ownId);
    if (taken) throw new HttpError(409, `The command "${command}" is already used by another prompt`);
  }

  create(input: PromptInput): Promise<SavedPrompt> {
    return this.serial(async () => {
      if (this.prompts.size >= MAX_PROMPTS) throw new HttpError(413, `The prompt list is full (${MAX_PROMPTS})`);
      this.checkCommand(input.command, null);
      const now = new Date().toISOString();
      const prompt: SavedPrompt = { ...input, id: randomUUID(), createdAt: now, updatedAt: now };
      await this.commit(new Map(this.prompts).set(prompt.id, prompt));
      return prompt;
    });
  }

  update(id: string, input: PromptInput): Promise<SavedPrompt> {
    return this.serial(async () => {
      const old = this.prompts.get(id);
      if (!old) throw new PromptNotFoundError(id);
      this.checkCommand(input.command, id);
      const next: SavedPrompt = { ...input, id, createdAt: old.createdAt, updatedAt: new Date().toISOString() };
      await this.commit(new Map(this.prompts).set(id, next));
      return next;
    });
  }

  remove(id: string): Promise<void> {
    return this.serial(async () => {
      if (!this.prompts.has(id)) throw new PromptNotFoundError(id);
      const next = new Map(this.prompts);
      next.delete(id);
      await this.commit(next);
    });
  }
}
