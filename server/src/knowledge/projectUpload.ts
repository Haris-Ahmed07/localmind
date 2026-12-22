import { HttpError } from '../errors.js';
import { collectionNameFor, type ProjectStore } from '../projects.js';
import type { MemoryStore } from '../memory/store.js';
import type { Embedder } from './embed.js';
import { extractDocumentText } from './extract.js';
import { cleanFileName } from './files.js';
import type { KnowledgeStore } from './store.js';

export interface ProjectUploadDeps {
  store: KnowledgeStore;
  embed: Embedder;
  projects: ProjectStore;
  memory: MemoryStore;
  /** Picks an installed embedding model when none is set. */
  ensureEmbeddingModel: () => Promise<void>;
}

export interface ProjectUploadResult {
  docId: string;
  name: string;
  chars: number;
  chunks: number;
  /** False when no embedding model worked. The text is kept, and a re-embed job adds the vectors later. */
  embedded: boolean;
}

/** Saves a file in the knowledge collection of a project. The first file creates the collection. */
export class ProjectUploads {
  constructor(private readonly deps: ProjectUploadDeps) {}

  async upload(projectId: string, rawName: string, bytes: Buffer): Promise<ProjectUploadResult> {
    const { store, embed, projects } = this.deps;
    const project = projects.get(projectId);
    const name = cleanFileName(rawName);
    if (name === null) throw new HttpError(400, 'Add ?filename=<name with extension>');
    if (bytes.length === 0) throw new HttpError(400, 'The request body is empty. Send the file bytes.');
    const text = await extractDocumentText(name, bytes);
    await this.deps.ensureEmbeddingModel().catch(() => undefined);
    const collection = project.collection ?? collectionNameFor(projectId);
    let created = false;
    if (!store.has(collection)) {
      await store.create(collection).then(() => { created = true; }, (error: unknown) => {
        if (!(error instanceof HttpError && error.status === 409)) throw error;
      });
    }
    const doc = await store.addDocument(collection, name, text, embed, { bytes, metadata: { uploadedAt: new Date().toISOString() }, tolerateEmbedError: true });
    if (project.collection !== collection) {
      try {
        await projects.mutate(projectId, (latest) => ({ ...latest, collection }));
      } catch (error) {
        // The project does not know the file, so nothing may keep it. A failed cleanup must not hide the first error.
        await (created ? store.remove(collection) : store.removeDocument(collection, doc.id)).catch(() => undefined);
        throw error;
      }
    }
    return { docId: doc.id, name, chars: doc.chars, chunks: doc.chunks, embedded: doc.embedded !== false };
  }

  /** Deletes the knowledge collection and the memories of a project that is being removed. */
  async removeProjectData(projectId: string): Promise<void> {
    const { store, memory, projects } = this.deps;
    const collection = projects.get(projectId).collection ?? collectionNameFor(projectId);
    if (store.has(collection)) await store.remove(collection);
    await memory.removeProject(projectId);
  }
}
