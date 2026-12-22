import { randomBytes } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './atomicFile.js';
import type { Chat } from './chats.js';
import { HttpError } from './errors.js';
import { isPlainObject, type JsonObject } from './presets.js';

/** One message of a snapshot. It holds no images, tool results or sources. */
export interface SharedMessage {
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
  thinkingSeconds?: number;
  stats?: JsonObject;
  createdAt: string;
}

/** A copy of one chat at the time of the share. It does not follow later changes. */
export interface SharedChat {
  id: string;
  title: string;
  model: string;
  sharedAt: string;
  messages: SharedMessage[];
}

export interface ShareSummary {
  id: string;
  title: string;
  sharedAt: string;
  messageCount: number;
}

const MAX_SHARES = 500;
/** 128 bits as 32 hex characters. */
const SHARE_ID_BYTES = 16;
const SHARE_ID_PATTERN = /^[0-9a-f]{32}$/;

class ShareNotFoundError extends HttpError {
  constructor() {
    super(404, 'This link does not exist or was revoked');
  }
}

export const isShareId = (id: unknown): id is string => typeof id === 'string' && SHARE_ID_PATTERN.test(id);

/** Copies only what a reader needs: the text of the user and assistant messages. The system prompt, images, tool results and sources stay private. */
export function snapshotOf(chat: Chat, id: string, now = new Date().toISOString()): SharedChat {
  const messages = chat.messages.flatMap((message): SharedMessage[] => {
    if (message.role === 'system') return [];
    return [{
      role: message.role, content: message.content, createdAt: message.createdAt,
      ...(message.thinking && { thinking: message.thinking }),
      ...(message.thinkingSeconds !== undefined && { thinkingSeconds: message.thinkingSeconds }),
      ...(message.stats && { stats: message.stats }),
    }];
  });
  return { id, title: chat.title, model: chat.model, sharedAt: now, messages };
}

function summarize(share: SharedChat): ShareSummary {
  return { id: share.id, title: share.title, sharedAt: share.sharedAt, messageCount: share.messages.length };
}

function isSharedChat(value: unknown, id: string): value is SharedChat {
  return isPlainObject(value) && value.id === id && typeof value.title === 'string' && typeof value.sharedAt === 'string' && Array.isArray(value.messages);
}

/** DATA_DIR/shares/<id>.json. The id is the only key to a snapshot, so it must stay random. */
export class ShareStore {
  private readonly index = new Map<string, ShareSummary>();

  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
    for (const file of readdirSync(dir)) {
      const id = file.replace(/\.json$/, '');
      if (!file.endsWith('.json') || !isShareId(id)) continue;
      try {
        const parsed: unknown = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
        if (isSharedChat(parsed, id)) this.index.set(id, summarize(parsed));
      } catch (error) {
        console.warn(`Skipping unreadable share file ${file}:`, error instanceof Error ? error.message : error);
      }
    }
  }

  private fileFor(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  /** Newest first. */
  list(): ShareSummary[] {
    return [...this.index.values()].sort((a, b) => b.sharedAt.localeCompare(a.sharedAt));
  }

  async create(chat: Chat): Promise<ShareSummary> {
    if (this.index.size >= MAX_SHARES) throw new HttpError(413, `Too many shared links (${MAX_SHARES}). Revoke some first.`);
    const share = snapshotOf(chat, randomBytes(SHARE_ID_BYTES).toString('hex'));
    await writeFileAtomic(this.fileFor(share.id), JSON.stringify(share));
    const summary = summarize(share);
    this.index.set(share.id, summary);
    return summary;
  }

  /** Reads one snapshot. An unknown, malformed or revoked id gives the same 404. */
  async get(id: string): Promise<SharedChat> {
    if (!isShareId(id) || !this.index.has(id)) throw new ShareNotFoundError();
    let text: string;
    try {
      text = await readFile(this.fileFor(id), 'utf8');
    } catch (error) {
      // The file went away after the index was built.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new ShareNotFoundError();
      throw error;
    }
    const parsed: unknown = JSON.parse(text);
    if (!isSharedChat(parsed, id)) throw new ShareNotFoundError();
    return parsed;
  }

  async revoke(id: string): Promise<void> {
    if (!isShareId(id) || !this.index.delete(id)) throw new ShareNotFoundError();
    await rm(this.fileFor(id), { force: true });
  }
}
