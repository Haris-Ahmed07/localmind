import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { AtomicJson } from '../atomicJson.js';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { topK } from '../knowledge/vectors.js';

export type MemorySource = 'manual' | 'auto';

export interface Memory {
  id: string;
  /** Who made it: the user (manual) or the model (auto). Older files have no value and count as manual. */
  source?: MemorySource;
  sessionId?: string;
  /** Set when the memory came from a chat in a project. */
  projectId?: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  vector?: number[];
}

interface MemoryFile {
  instructions: string;
  memories: Memory[];
}

export type PublicMemory = Omit<Memory, 'vector' | 'source'> & { source: MemorySource };

/** Vectors are large and of no use to a client. */
export function publicMemory(memory: Memory): PublicMemory {
  return {
    id: memory.id, text: memory.text, source: memory.source ?? 'manual', createdAt: memory.createdAt, updatedAt: memory.updatedAt,
    ...(memory.sessionId && { sessionId: memory.sessionId }), ...(memory.projectId && { projectId: memory.projectId }),
  };
}

export const MAX_MEMORY_CHARS = 1000;
export const MAX_INSTRUCTION_CHARS = 20_000;
const MAX_MEMORIES = 2000;

export function validateMemoryText(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_MEMORY_CHARS) {
    throw new HttpError(400, `"text" must be a string of 1 to ${MAX_MEMORY_CHARS} characters`);
  }
  return value.trim();
}

/** DATA_DIR/memory.json: the always-on instructions and the list of long-term memories. */
export class MemoryStore {
  private data: MemoryFile = { instructions: '', memories: [] };
  private readonly file: AtomicJson;

  constructor(filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    this.file = new AtomicJson(filePath);
    const raw = this.file.read();
    if (isPlainObject(raw)) {
      this.data = {
        instructions: typeof raw.instructions === 'string' ? raw.instructions : '',
        memories: Array.isArray(raw.memories) ? (raw.memories as Memory[]) : [],
      };
    }
  }

  instructions(): string {
    return this.data.instructions;
  }

  async setInstructions(text: unknown): Promise<string> {
    if (typeof text !== 'string' || text.length > MAX_INSTRUCTION_CHARS) throw new HttpError(400, `"instructions" must be a string up to ${MAX_INSTRUCTION_CHARS} characters`);
    this.data = { ...this.data, instructions: text };
    await this.file.write(this.data);
    return text;
  }

  /** All memories of every project, without their vectors, newest first. For the admin page. */
  list(): PublicMemory[] {
    return this.withVectors().map(publicMemory);
  }

  withVectors(): Memory[] {
    return [...this.data.memories].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async add(text: string, vector?: number[], origin: { source: MemorySource; sessionId?: string; projectId?: string } = { source: 'manual' }): Promise<Memory> {
    if (this.data.memories.length >= MAX_MEMORIES) throw new HttpError(413, 'The memory list is full');
    const now = new Date().toISOString();
    const memory: Memory = {
      id: randomUUID(), text, source: origin.source, createdAt: now, updatedAt: now,
      ...(origin.sessionId && { sessionId: origin.sessionId }), ...(origin.projectId && { projectId: origin.projectId }), ...(vector && { vector }),
    };
    this.data = { ...this.data, memories: [...this.data.memories, memory] };
    await this.file.write(this.data);
    return memory;
  }

  async update(id: string, text: string, vector?: number[]): Promise<Memory> {
    const old = this.data.memories.find((m) => m.id === id);
    if (!old) throw new HttpError(404, 'Memory not found');
    const next: Memory = {
      id: old.id, text, createdAt: old.createdAt, ...(old.source && { source: old.source }), ...(old.sessionId && { sessionId: old.sessionId }), ...(old.projectId && { projectId: old.projectId }), updatedAt: new Date().toISOString(), ...(vector && { vector }) };
    this.data = { ...this.data, memories: this.data.memories.map((m) => (m.id === id ? next : m)) };
    await this.file.write(this.data);
    return next;
  }

  /** Deletes every memory of one project. Returns how many. */
  async removeProject(projectId: string): Promise<number> {
    const kept = this.data.memories.filter((m) => m.projectId !== projectId);
    const removed = this.data.memories.length - kept.length;
    if (removed === 0) return 0;
    this.data = { ...this.data, memories: kept };
    await this.file.write(this.data);
    return removed;
  }

  async remove(id: string): Promise<void> {
    if (!this.data.memories.some((m) => m.id === id)) throw new HttpError(404, 'Memory not found');
    this.data = { ...this.data, memories: this.data.memories.filter((m) => m.id !== id) };
    await this.file.write(this.data);
  }

  /** The memories that a search may see. With a project id: only that project. Without: only the untagged (global) ones. */
  private visible(projectId?: string): Memory[] {
    return this.data.memories.filter((m) => m.projectId === projectId);
  }

  /** Best matches by embedding. Memories without a vector are skipped. */
  searchByVector(query: number[], k: number, projectId?: string): Memory[] {
    return topK(this.visible(projectId).filter((m) => m.vector), (m) => m.vector ?? [], query, k).map((r) => r.item);
  }

  recent(k: number, projectId?: string): Memory[] {
    return this.withVectors().filter((m) => m.projectId === projectId).slice(0, k);
  }

  /** Words match, for stores with no embedding model. */
  searchByText(query: string, k: number, projectId?: string): Memory[] {
    const words = new Set(normalize(query).split(' ').filter((w) => w.length > 2));
    return this.visible(projectId)
      .map((memory) => ({ memory, hits: normalize(memory.text).split(' ').filter((w) => words.has(w)).length }))
      .filter((entry) => entry.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, k)
      .map((entry) => entry.memory);
  }
}

export function normalize(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}
