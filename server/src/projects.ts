import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { AtomicJson } from './atomicJson.js';
import { isChatId } from './chats.js';
import { HttpError } from './errors.js';
import { isPlainObject } from './presets.js';

const MEMORY_SCOPES = ['global', 'project', 'off'] as const;
export type MemoryScope = (typeof MEMORY_SCOPES)[number];

export type ProjectOptions = { temperature?: number; num_ctx?: number };

export interface Project {
  id: string;
  name: string;
  /** An emoji or the name of an icon of the web app. */
  icon: string;
  description: string;
  systemPrompt: string;
  model?: string;
  think?: boolean;
  options?: ProjectOptions;
  /** Knowledge collection of the project files. The server creates it with the first file. */
  collection?: string;
  memoryScope: MemoryScope;
  createdAt: string;
  updatedAt: string;
}

/** What a client may set. The id, the collection and the times belong to the server. */
export type ProjectInput = Omit<Project, 'id' | 'collection' | 'createdAt' | 'updatedAt'>;

export const MAX_SYSTEM_PROMPT_CHARS = 20_000;
const MAX_PROJECTS = 200;
export const DEFAULT_ICON = 'Folder';
const MAX_NAME_CHARS = 80;
const MAX_ICON_CHARS = 40;
const MAX_DESCRIPTION_CHARS = 500;
const MAX_MODEL_CHARS = 200;
const MAX_TEMPERATURE = 2;
const MIN_NUM_CTX = 512;
const MAX_NUM_CTX = 1_048_576;
const COLLECTION_NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export class ProjectValidationError extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

export class ProjectNotFoundError extends HttpError {
  constructor(id: string) {
    super(404, `Project ${id} not found`);
  }
}

/** The knowledge collection of a project is named by its id, so two uploads at once agree on it. */
export const collectionNameFor = (projectId: string): string => `project-${projectId.replaceAll('-', '')}`;

function text(value: unknown, field: string, max: number, required = false): string {
  if (typeof value !== 'string' || value.length > max || (required && value.trim() === '')) {
    throw new ProjectValidationError(`"${field}" must be a${required ? ' non-empty' : ''} string up to ${max} characters`);
  }
  return value;
}

function parseOptions(raw: unknown): ProjectOptions {
  if (!isPlainObject(raw)) throw new ProjectValidationError('"options" must be an object');
  const options: ProjectOptions = {};
  if (raw.temperature !== undefined) {
    if (typeof raw.temperature !== 'number' || !Number.isFinite(raw.temperature) || raw.temperature < 0 || raw.temperature > MAX_TEMPERATURE) {
      throw new ProjectValidationError(`"options.temperature" must be a number from 0 to ${MAX_TEMPERATURE}`);
    }
    options.temperature = raw.temperature;
  }
  if (raw.num_ctx !== undefined) {
    if (typeof raw.num_ctx !== 'number' || !Number.isInteger(raw.num_ctx) || raw.num_ctx < MIN_NUM_CTX || raw.num_ctx > MAX_NUM_CTX) {
      throw new ProjectValidationError(`"options.num_ctx" must be a whole number from ${MIN_NUM_CTX} to ${MAX_NUM_CTX}`);
    }
    options.num_ctx = raw.num_ctx;
  }
  return options;
}

export function parseProjectInput(raw: unknown): ProjectInput {
  if (!isPlainObject(raw)) throw new ProjectValidationError('Project must be a JSON object');
  const options = raw.options === undefined || raw.options === null ? {} : parseOptions(raw.options);
  const scope = raw.memoryScope ?? 'global';
  if (typeof scope !== 'string' || !(MEMORY_SCOPES as readonly string[]).includes(scope)) {
    throw new ProjectValidationError(`"memoryScope" must be one of: ${MEMORY_SCOPES.join(', ')}`);
  }
  if (raw.think !== undefined && raw.think !== null && typeof raw.think !== 'boolean') throw new ProjectValidationError('"think" must be true or false');
  const model = raw.model === undefined || raw.model === null || raw.model === '' ? undefined : text(raw.model, 'model', MAX_MODEL_CHARS);
  return {
    name: text(raw.name, 'name', MAX_NAME_CHARS, true).trim(),
    icon: raw.icon === undefined ? DEFAULT_ICON : text(raw.icon, 'icon', MAX_ICON_CHARS, true).trim(),
    description: raw.description === undefined ? '' : text(raw.description, 'description', MAX_DESCRIPTION_CHARS),
    systemPrompt: raw.systemPrompt === undefined ? '' : text(raw.systemPrompt, 'systemPrompt', MAX_SYSTEM_PROMPT_CHARS),
    memoryScope: scope as MemoryScope,
    ...(model !== undefined && { model }),
    ...(typeof raw.think === 'boolean' && { think: raw.think }),
    ...(Object.keys(options).length > 0 && { options }),
  };
}

function parseStoredProject(id: string, raw: unknown): Project {
  const shown: string = id;
  if (!isChatId(id)) throw new ProjectValidationError(`Project id "${shown.slice(0, 40)}" is not a UUID`);
  if (!isPlainObject(raw)) throw new ProjectValidationError(`Project ${id} must be a JSON object`);
  if (raw.id !== id) throw new ProjectValidationError(`Project ${id} has a different "id" inside`);
  if (typeof raw.createdAt !== 'string' || typeof raw.updatedAt !== 'string') throw new ProjectValidationError(`Project ${id} needs "createdAt" and "updatedAt"`);
  if (raw.collection !== undefined && (typeof raw.collection !== 'string' || !COLLECTION_NAME.test(raw.collection))) {
    throw new ProjectValidationError(`Project ${id} has an invalid "collection"`);
  }
  return {
    ...parseProjectInput(raw), id, createdAt: raw.createdAt, updatedAt: raw.updatedAt,
    ...(typeof raw.collection === 'string' && { collection: raw.collection }),
  };
}

/** The file is an object that maps the project id to the project. A restore with the merge mode needs that shape. */
export function parseProjectMap(raw: unknown): Map<string, Project> {
  if (!isPlainObject(raw)) throw new ProjectValidationError('projects file must hold a JSON object');
  const entries = Object.entries(raw);
  if (entries.length > MAX_PROJECTS) throw new ProjectValidationError(`projects file holds more than ${MAX_PROJECTS} projects`);
  return new Map(entries.map(([id, value]) => [id, parseStoredProject(id, value)]));
}

/** DATA_DIR/projects.json. Every change runs one after another on the newest state, so two writers never lose each other. */
export class ProjectStore {
  private projects = new Map<string, Project>();
  private tail: Promise<void> = Promise.resolve();
  private readonly file: AtomicJson;

  constructor(filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.file = new AtomicJson(filePath);
    const raw = this.file.read();
    if (raw !== null) this.projects = parseProjectMap(raw);
  }

  /** By name, A to Z. */
  list(): Project[] {
    return [...this.projects.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id: string): Project {
    const project = this.projects.get(id);
    if (!project) throw new ProjectNotFoundError(id);
    return project;
  }

  /** Null for no id or for a project that is gone. A chat that points to a removed project is a plain chat. */
  find(id: string | null | undefined): Project | null {
    return id ? (this.projects.get(id) ?? null) : null;
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work);
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }

  private async commit(next: Map<string, Project>): Promise<void> {
    await this.file.write(Object.fromEntries(next));
    this.projects = next;
  }

  create(input: ProjectInput): Promise<Project> {
    return this.serial(async () => {
      if (this.projects.size >= MAX_PROJECTS) throw new HttpError(413, `The project list is full (${MAX_PROJECTS})`);
      const now = new Date().toISOString();
      const project: Project = { ...input, id: randomUUID(), createdAt: now, updatedAt: now };
      await this.commit(new Map(this.projects).set(project.id, project));
      return project;
    });
  }

  /** Reads, changes and saves one project. The id and the creation time cannot change. */
  mutate(id: string, change: (project: Project) => Project): Promise<Project> {
    return this.serial(async () => {
      const old = this.get(id);
      const next: Project = { ...change(old), id, createdAt: old.createdAt, updatedAt: new Date().toISOString() };
      await this.commit(new Map(this.projects).set(id, next));
      return next;
    });
  }

  /** The editable fields are replaced. A field that the input leaves out is removed. The collection stays. */
  update(id: string, input: ProjectInput): Promise<Project> {
    return this.mutate(id, (old) => ({ ...input, id, createdAt: old.createdAt, updatedAt: old.updatedAt, ...(old.collection && { collection: old.collection }) }));
  }

  remove(id: string): Promise<void> {
    return this.serial(async () => {
      this.get(id);
      const next = new Map(this.projects);
      next.delete(id);
      await this.commit(next);
    });
  }
}
