import { EMPTY_SESSION, type AttachedDoc, type ChatStore } from '../chats.js';
import { tryEmbed } from '../agent/tools/knowledgeTools.js';
import { HttpError } from '../errors.js';
import { stripLeadingReasoning } from '../harness/text.js';
import type { RequestQueue } from '../harness/queue.js';
import type { HarnessSettings } from '../harness/settings.js';
import type { MemoryStore } from '../memory/store.js';
import type { Embedder } from './embed.js';
import { extractDocumentText } from './extract.js';
import { cleanFileName } from './files.js';
import type { KnowledgeStore } from './store.js';

export const CHAT_UPLOADS = 'chat-uploads';

export interface UploadResult {
  docId: string;
  name: string;
  chars: number;
  chunks: number;
  preview: string;
  /** False when no embedding model worked. The file and its text are kept, and a re-embed job adds the vectors later. */
  embedded: boolean;
}

export interface ChatUploadDeps {
  store: KnowledgeStore;
  embed: Embedder;
  chats: ChatStore;
  memory: MemoryStore;
  queue: RequestQueue;
  settings: () => HarnessSettings;
  ollamaUrl: string;
  lock: (sessionId: string) => boolean;
  unlock: (sessionId: string) => void;
  /** Picks an installed embedding model when none is set. */
  ensureEmbeddingModel: () => Promise<void>;
}

const PREVIEW_CHARS = 300;
const DESCRIPTION_CHARS = 120;
const DESCRIBE_INPUT_CHARS = 1500;
const DESCRIBE_TOKENS = 60;
const DESCRIBE_TIMEOUT_MS = 30_000;
const MAX_ATTACHED = 50;
const DESCRIBE_INSTRUCTION = 'Describe the document in one short line of at most 15 words. Reply with that line only.';

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** First 120 characters on one line. Used when no model can describe the file. */
function fallbackDescription(text: string): string {
  return oneLine(text).slice(0, DESCRIPTION_CHARS);
}

function memoryNote(name: string, description: string, uploadedAt: string): string {
  return `User uploaded ${name} (${description}) on ${uploadedAt.slice(0, 10)}; it is in the knowledge base.`;
}

export class ChatUploads {
  constructor(private readonly deps: ChatUploadDeps) {}

  /** One short line about the file from the fast model. Reasoning is cut. Any failure gives the fallback. */
  private async describe(name: string, text: string): Promise<string> {
    const fallback = fallbackDescription(text);
    const model = this.deps.settings().router.fast;
    if (model === '') return fallback;
    const signal = AbortSignal.timeout(DESCRIBE_TIMEOUT_MS);
    try {
      const slot = await this.deps.queue.acquire({ priority: 'background', model, path: '/agent/sessions/files', signal });
      try {
        const response = await fetch(`${this.deps.ollamaUrl}/api/chat`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          signal,
          body: JSON.stringify({
            model, stream: false, think: false, options: { temperature: 0, num_predict: DESCRIBE_TOKENS },
            messages: [{ role: 'system', content: DESCRIBE_INSTRUCTION }, { role: 'user', content: `File: ${name}\n\n${text.slice(0, DESCRIBE_INPUT_CHARS)}` }],
          }),
        });
        const data = (await response.json()) as { message?: { content?: unknown } };
        const content = typeof data.message?.content === 'string' ? stripLeadingReasoning(data.message.content) : '';
        return oneLine(content).slice(0, DESCRIPTION_CHARS) || fallback;
      } finally {
        slot.release();
      }
    } catch {
      return fallback;
    }
  }

  private async writeNote(sessionId: string, doc: AttachedDoc, text: string): Promise<void> {
    const note = memoryNote(doc.name, await this.describe(doc.name, text), doc.uploadedAt);
    const vector = await tryEmbed(this.deps.embed, note);
    await this.deps.memory.add(note, vector ?? undefined, { source: 'auto', sessionId });
  }

  /** Saves the file in the knowledge base and links it to the session. `note` ends when the memory entry is written. It never rejects. */
  async upload(sessionId: string, rawName: string, bytes: Buffer): Promise<{ result: UploadResult; note: Promise<void> }> {
    const name = cleanFileName(rawName);
    if (name === null) throw new HttpError(400, 'Add ?filename=<name with extension>');
    if (bytes.length === 0) throw new HttpError(400, 'The request body is empty. Send the file bytes.');
    await this.deps.chats.get(sessionId);
    if (!this.deps.lock(sessionId)) throw new HttpError(409, 'This session is busy with another request.');
    try {
      const text = await extractDocumentText(name, bytes);
      await this.deps.ensureEmbeddingModel().catch(() => undefined);
      if (!this.deps.store.has(CHAT_UPLOADS)) {
        await this.deps.store.create(CHAT_UPLOADS).catch((error: unknown) => {
          if (!(error instanceof HttpError && error.status === 409)) throw error;
        });
      }
      const uploadedAt = new Date().toISOString();
      const doc = await this.deps.store.addDocument(CHAT_UPLOADS, name, text, this.deps.embed, { bytes, metadata: { sessionId, uploadedAt }, tolerateEmbedError: true });
      const attached: AttachedDoc = { docId: doc.id, collection: CHAT_UPLOADS, name, uploadedAt };
      await this.deps.chats.mutate(sessionId, (chat) => {
        const session = chat.session ?? EMPTY_SESSION;
        return { ...chat, session: { ...session, attachedDocs: [...(session.attachedDocs ?? []), attached].slice(-MAX_ATTACHED) } };
      });
      const note = this.deps.settings().knowledge.memoryNoteOnUpload
        ? this.writeNote(sessionId, attached, text).catch((error: unknown) => console.warn('Memory note for an upload failed:', error instanceof Error ? error.message : error))
        : Promise.resolve();
      return {
        result: { docId: doc.id, name, chars: doc.chars, chunks: doc.chunks, preview: oneLine(text).slice(0, PREVIEW_CHARS), embedded: doc.embedded !== false },
        note,
      };
    } finally {
      this.deps.unlock(sessionId);
    }
  }
}
