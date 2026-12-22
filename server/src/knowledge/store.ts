import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AtomicJson } from '../atomicJson.js';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { chunkText } from './chunk.js';
import type { Embedder } from './embed.js';
import { extractDocumentText } from './extract.js';
import { storedExtension } from './files.js';
import { isWindowsReservedName } from '../windowsNames.js';
import { topK } from './vectors.js';

export interface DocMetadata {
  sessionId?: string;
  uploadedAt?: string;
}

export interface DocumentInfo {
  id: string;
  /** The original file name. */
  name: string;
  chars: number;
  chunks: number;
  createdAt: string;
  /** False when the text is saved but has no vectors yet. Documents from older versions have no value and count as embedded. */
  embedded?: boolean;
  /** Name of the stored original: "<id><ext>". Older documents have none. */
  file?: string;
  size?: number;
  metadata?: DocMetadata;
}

/** What a client sees. The stored file name stays inside. */
export type PublicDocument = Omit<DocumentInfo, 'file' | 'embedded'> & { embedded: boolean; hasFile: boolean };

export function publicDocument(doc: DocumentInfo): PublicDocument {
  const { file, embedded, ...rest } = doc;
  return { ...rest, embedded: embedded !== false, hasFile: file !== undefined };
}

interface StoredChunk {
  doc: string;
  /** Position in the document. Older chunks have none. */
  n?: number;
  text: string;
  /** Empty while the document is not embedded. */
  vector: number[];
}

export interface AddOptions {
  /** The original file. It is kept next to the collection. */
  bytes?: Buffer;
  metadata?: DocMetadata;
  /** Keep the document without vectors when embedding fails. Without it the error goes to the caller. */
  tolerateEmbedError?: boolean;
}

interface Collection {
  name: string;
  documents: DocumentInfo[];
  chunks: StoredChunk[];
}

export interface CollectionInfo {
  name: string;
  documents: number;
  chunks: number;
}

export interface SearchHit {
  collection: string;
  docId: string;
  document: string;
  /** Position of the chunk in its document, from 0. */
  chunk: number;
  text: string;
  score: number;
}

const NAME_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_CHUNKS_PER_COLLECTION = 50_000;
const VECTOR_DECIMALS = 1e6;
const FILES_DIR = 'files';
const TEXT_SUFFIX = '.extracted.txt';
const STORED_FILE = /^[0-9a-f-]{36}(?:\.[a-z0-9]{1,8})?$/;

function roundVector(vector: number[]): number[] {
  return vector.map((n) => Math.round(n * VECTOR_DECIMALS) / VECTOR_DECIMALS);
}

function validateCollectionName(name: unknown): string {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    throw new HttpError(400, 'Collection name must use letters, digits, "-" or "_" (1 to 64 characters)');
  }
  if (isWindowsReservedName(name)) throw new HttpError(400, `"${name}" is a reserved file name on Windows`);
  return name.toLowerCase();
}

export function parseCollection(raw: unknown, name: string): Collection {
  if (!isPlainObject(raw) || !Array.isArray(raw.documents) || !Array.isArray(raw.chunks)) throw new Error(`Collection "${name}" is damaged`);
  return { name, documents: raw.documents as DocumentInfo[], chunks: raw.chunks as StoredChunk[] };
}

/** One JSON file per collection in DATA_DIR/knowledge. Vectors are searched flat. */
export class KnowledgeStore {
  private readonly collections = new Map<string, Collection>();
  private readonly files = new Map<string, AtomicJson>();
  private readonly filesDir: string;
  // Changes run one after the other. Each builds on the state that the previous one saved.
  private changes: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    this.filesDir = path.join(dir, FILES_DIR);
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const name = file.slice(0, -'.json'.length);
      try {
        this.collections.set(name, parseCollection(this.fileFor(name).read(), name));
      } catch (error) {
        console.warn(`Skipping unreadable knowledge file ${file}:`, error instanceof Error ? error.message : error);
      }
    }
  }

  private fileFor(name: string): AtomicJson {
    let file = this.files.get(name);
    if (!file) {
      file = new AtomicJson(path.join(this.dir, `${name}.json`));
      this.files.set(name, file);
    }
    return file;
  }

  private collection(name: string): Collection {
    const found = this.collections.get(name);
    if (!found) throw new HttpError(404, `Collection "${name}" does not exist`);
    return found;
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const run = this.changes.then(work);
    this.changes = run.catch(() => undefined);
    return run;
  }

  list(): CollectionInfo[] {
    return [...this.collections.values()].map((c) => ({ name: c.name, documents: c.documents.length, chunks: c.chunks.length }));
  }

  names(): string[] {
    return [...this.collections.keys()];
  }

  async create(rawName: unknown): Promise<CollectionInfo> {
    const name = validateCollectionName(rawName);
    return this.serial(async () => {
      if (this.collections.has(name)) throw new HttpError(409, `Collection "${name}" already exists`);
      const collection: Collection = { name, documents: [], chunks: [] };
      await this.fileFor(name).write(collection);
      this.collections.set(name, collection);
      return { name, documents: 0, chunks: 0 };
    });
  }

  async remove(rawName: string): Promise<void> {
    const name = validateCollectionName(rawName);
    return this.serial(async () => {
      this.collection(name);
      await rm(path.join(this.dir, `${name}.json`), { force: true });
      await rm(this.collectionFiles(name), { recursive: true, force: true });
      this.collections.delete(name);
      this.files.delete(name);
    });
  }

  documents(rawName: string): PublicDocument[] {
    return this.collection(validateCollectionName(rawName)).documents.map(publicDocument);
  }

  has(rawName: string): boolean {
    return this.collections.has(rawName);
  }

  /** Folder of the originals of one collection. The name is validated, so it cannot leave the files folder. */
  private collectionFiles(name: string): string {
    return path.join(this.filesDir, validateCollectionName(name));
  }

  private docOf(name: string, docId: string): DocumentInfo {
    const doc = this.collection(name).documents.find((d) => d.id === docId);
    if (!doc) throw new HttpError(404, 'Document not found');
    return doc;
  }

  /** Path of the original, or null when the document has none. A damaged or tampered name gives null. */
  private originalPath(name: string, doc: DocumentInfo): string | null {
    return doc.file !== undefined && STORED_FILE.test(doc.file) ? path.join(this.collectionFiles(name), doc.file) : null;
  }

  private textPath(name: string, docId: string): string {
    return path.join(this.collectionFiles(name), `${docId}${TEXT_SUFFIX}`);
  }

  private async deleteFiles(name: string, doc: DocumentInfo): Promise<void> {
    const original = this.originalPath(name, doc);
    if (original !== null) await rm(original, { force: true });
    await rm(this.textPath(name, doc.id), { force: true });
  }

  /** The original file for a download. */
  original(rawName: string, docId: string): { path: string; name: string } {
    const name = validateCollectionName(rawName);
    const doc = this.docOf(name, docId);
    const file = this.originalPath(name, doc);
    if (file === null) throw new HttpError(404, 'This document has no stored file. It was added before files were kept.');
    return { path: file, name: doc.name };
  }

  /** The extracted text. Null for documents from older versions that kept no text. */
  async documentText(rawName: string, docId: string): Promise<string | null> {
    const name = validateCollectionName(rawName);
    const doc = this.docOf(name, docId);
    const saved = await readFile(this.textPath(name, docId), 'utf8').catch(() => null);
    if (saved !== null) return saved;
    const file = this.originalPath(name, doc);
    if (file === null) return null;
    const bytes = await readFile(file).catch(() => null);
    return bytes === null ? null : extractDocumentText(doc.name, bytes);
  }

  /** Every document with its collection, for the re-embed job. */
  allDocuments(): Array<{ collection: string; doc: PublicDocument }> {
    return [...this.collections.values()].flatMap((c) => c.documents.map((doc) => ({ collection: c.name, doc: publicDocument(doc) })));
  }

  async addDocument(rawName: string, fileName: string, text: string, embed: Embedder | null, options: AddOptions = {}): Promise<DocumentInfo> {
    const name = validateCollectionName(rawName);
    const pieces = chunkText(text);
    if (pieces.length === 0) throw new HttpError(400, 'The file has no text');
    this.collection(name);
    let vectors: number[][] | null = null;
    if (embed) {
      try {
        vectors = await embed(pieces);
      } catch (error) {
        if (!(options.tolerateEmbedError && error instanceof HttpError)) throw error;
      }
    }
    const id = randomUUID();
    const { bytes, metadata } = options;
    const doc: DocumentInfo = {
      id, name: fileName, chars: text.length, chunks: pieces.length, createdAt: new Date().toISOString(), embedded: vectors !== null,
      ...(bytes && { file: `${id}${storedExtension(fileName)}`, size: bytes.length }), ...(metadata && { metadata }),
    };
    const added = pieces.map((piece, n): StoredChunk => ({ doc: id, n, text: piece, vector: vectors ? roundVector(vectors[n] ?? []) : [] }));
    return this.serial(async () => {
      // The collection may have been removed while the embedding ran.
      const current = this.collection(name);
      if (current.chunks.length + added.length > MAX_CHUNKS_PER_COLLECTION) throw new HttpError(413, 'The collection is full');
      await mkdir(this.collectionFiles(name), { recursive: true });
      const original = this.originalPath(name, doc);
      if (original !== null && bytes) await writeFile(original, bytes);
      await writeFile(this.textPath(name, id), text);
      const next: Collection = { name, documents: [...current.documents, doc], chunks: [...current.chunks, ...added] };
      try {
        await this.fileFor(name).write(next);
      } catch (error) {
        await this.deleteFiles(name, doc);
        throw error;
      }
      this.collections.set(name, next);
      return doc;
    });
  }

  /** Cuts the saved text again and embeds it with the current model. */
  async reindexDocument(rawName: string, docId: string, embed: Embedder): Promise<PublicDocument> {
    const name = validateCollectionName(rawName);
    const text = await this.documentText(name, docId);
    if (text === null) throw new HttpError(409, 'This document has no stored text. Upload the file again.');
    const pieces = chunkText(text);
    if (pieces.length === 0) throw new HttpError(400, 'The file has no text');
    const vectors = await embed(pieces);
    return this.serial(async () => {
      const current = this.collection(name);
      const old = this.docOf(name, docId);
      const doc: DocumentInfo = { ...old, chars: text.length, chunks: pieces.length, embedded: true };
      const added = pieces.map((piece, n): StoredChunk => ({ doc: docId, n, text: piece, vector: roundVector(vectors[n] ?? []) }));
      const next: Collection = {
        name, documents: current.documents.map((d) => (d.id === docId ? doc : d)), chunks: [...current.chunks.filter((c) => c.doc !== docId), ...added],
      };
      await this.fileFor(name).write(next);
      this.collections.set(name, next);
      return publicDocument(doc);
    });
  }

  async removeDocument(rawName: string, docId: string): Promise<void> {
    const name = validateCollectionName(rawName);
    return this.serial(async () => {
      const current = this.collection(name);
      const doc = current.documents.find((d) => d.id === docId);
      if (!doc) throw new HttpError(404, 'Document not found');
      const next: Collection = { name, documents: current.documents.filter((d) => d.id !== docId), chunks: current.chunks.filter((c) => c.doc !== docId) };
      await this.fileFor(name).write(next);
      this.collections.set(name, next);
      await this.deleteFiles(name, doc);
    });
  }

  /** Best chunks over the chosen collections (all when none is named). */
  async search(query: string, collections: string[] | undefined, k: number, embed: Embedder): Promise<SearchHit[]> {
    const names = collections && collections.length > 0 ? collections : this.names();
    if (names.length === 0) return [];
    const [vector] = await embed([query]);
    return vector ? this.searchByVector(vector, names, k) : [];
  }

  /** Same as search with a vector that the caller made. `docIds` limits the search to some documents. */
  searchByVector(vector: readonly number[], collections: string[], k: number, docIds?: ReadonlySet<string>): SearchHit[] {
    const scored = collections.map((n) => this.collection(validateCollectionName(n))).flatMap((collection) => {
      const docName = new Map(collection.documents.map((d) => [d.id, d.name]));
      const usable = collection.chunks.filter((chunk) => chunk.vector.length > 0 && (docIds === undefined || docIds.has(chunk.doc)));
      return topK(usable, (chunk) => chunk.vector, vector, k).map(({ item, score }): SearchHit => ({
        collection: collection.name, docId: item.doc, document: docName.get(item.doc) ?? '?',
        chunk: item.n ?? collection.chunks.filter((c) => c.doc === item.doc).indexOf(item),
        text: item.text, score,
      }));
    });
    return scored.sort((a, b) => b.score - a.score).slice(0, k);
  }
}
