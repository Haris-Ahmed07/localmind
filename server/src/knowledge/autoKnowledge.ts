import type { AttachedDoc, ChatMessage } from '../chats.js';
import { HttpError } from '../errors.js';
import type { HarnessSettings } from '../harness/settings.js';
import type { JsonObject } from '../presets.js';
import type { Embedder } from './embed.js';
import type { KnowledgeStore, SearchHit } from './store.js';

/** A passage that was put into the prompt. `chunk` counts from 1. It is null when the whole file went in. */
export interface SourceRef {
  n: number;
  collection: string;
  docId: string;
  name: string;
  chunk: number | null;
  score: number;
}

export interface KnowledgeContext {
  /** The text for the latest user turn. */
  block: string;
  sources: SourceRef[];
}

export interface AutoKnowledgeInput {
  query: string;
  /** Files uploaded in this session. They are searched first. */
  sessionDocs: AttachedDoc[];
  /** Files uploaded since the previous user message. Their full text goes in when it is short. */
  freshDocs: AttachedDoc[];
  /** Collections to search. The setting is used when this is not given. */
  collections?: string[];
}

export type AutoKnowledge = (input: AutoKnowledgeInput) => Promise<KnowledgeContext | null>;

/** A fresh file goes in whole when its text fits in this share of the character budget. */
const FULL_TEXT_SHARE = 0.3;
// A passage cut shorter than this has no use.
const MIN_PASSAGE_CHARS = 300;
const SCORE_DECIMALS = 100;
const INTRO = 'Excerpts from the user\'s documents. Use them when they help. Cite the source number in square brackets, like [1]. If they do not help, ignore them.';

interface Entry {
  collection: string;
  docId: string;
  name: string;
  chunk: number | null;
  score: number;
  text: string;
}

export interface AutoKnowledgeDeps {
  store: KnowledgeStore;
  embed: Embedder;
  settings: () => HarnessSettings;
}

/** Files uploaded after the previous user message. The last user message is the current one. */
export function freshAttachments(docs: readonly AttachedDoc[], messages: readonly ChatMessage[]): AttachedDoc[] {
  const users = messages.filter((m) => m.role === 'user');
  const cutoff = users.length >= 2 ? (users[users.length - 2]?.createdAt ?? '') : '';
  return docs.filter((doc) => doc.uploadedAt > cutoff);
}

/**
 * Puts the block in front of the text of the latest user message.
 * Older messages and the system message stay as they are, so the KV cache prefix does not change.
 */
export function injectKnowledge(messages: JsonObject[], block: string): JsonObject[] {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message?.role !== 'user' || typeof message.content !== 'string') continue;
    const copy = [...messages];
    copy[index] = { ...message, content: `${block}\n\n# Question\n${message.content}` };
    return copy;
  }
  return messages;
}

function formatBlock(entries: readonly Entry[]): KnowledgeContext {
  const sources = entries.map((e, index): SourceRef => ({
    n: index + 1, collection: e.collection, docId: e.docId, name: e.name, chunk: e.chunk, score: Math.round(e.score * SCORE_DECIMALS) / SCORE_DECIMALS,
  }));
  const parts = entries.map((e, index) => `[${index + 1}] ${e.name} (${e.chunk === null ? 'full text' : `chunk ${e.chunk}`})\n${e.text}`);
  return { block: `# Relevant knowledge\n${INTRO}\n\n${parts.join('\n\n')}`, sources };
}

const toEntry = (hit: SearchHit): Entry => ({ collection: hit.collection, docId: hit.docId, name: hit.document, chunk: hit.chunk + 1, score: hit.score, text: hit.text });
const keyOf = (e: { docId: string; chunk: number | null }): string => `${e.docId}:${e.chunk}`;

/** Keeps the entries in order while their text fits the character budget. The last one may be cut. */
function withinBudget(entries: readonly Entry[], budget: number): Entry[] {
  const kept: Entry[] = [];
  let used = 0;
  for (const entry of entries) {
    const room = budget - used;
    if (entry.text.length <= room) {
      kept.push(entry);
      used += entry.text.length;
    } else {
      if (room >= MIN_PASSAGE_CHARS) kept.push({ ...entry, text: `${entry.text.slice(0, room)}…` });
      break;
    }
  }
  return kept;
}

/** Search for the latest user message: files of this session first, then the chosen collections. */
export function createAutoKnowledge({ store, embed, settings }: AutoKnowledgeDeps): AutoKnowledge {
  async function fullTexts(fresh: readonly AttachedDoc[], limit: number): Promise<Entry[]> {
    const entries: Entry[] = [];
    let used = 0;
    for (const doc of fresh) {
      if (!store.has(doc.collection)) continue;
      const text = (await store.documentText(doc.collection, doc.docId).catch(() => null))?.trim();
      if (!text || used + text.length > limit) continue;
      used += text.length;
      entries.push({ collection: doc.collection, docId: doc.docId, name: doc.name, chunk: null, score: 1, text });
    }
    return entries;
  }

  /** Null when no embedding model works. The chat goes on without search results. */
  async function queryVector(query: string): Promise<number[] | null> {
    try {
      return (await embed([query]))[0] ?? null;
    } catch (error) {
      if (error instanceof HttpError) return null;
      throw error;
    }
  }

  function sessionHits(vector: number[], docs: readonly AttachedDoc[], limit: number): SearchHit[] {
    const byCollection = new Map<string, Set<string>>();
    for (const doc of docs) {
      if (store.has(doc.collection)) byCollection.set(doc.collection, (byCollection.get(doc.collection) ?? new Set()).add(doc.docId));
    }
    return [...byCollection].flatMap(([collection, ids]) => store.searchByVector(vector, [collection], limit, ids)).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  return async ({ query, sessionDocs, freshDocs, collections }) => {
    const { autoKnowledgeTopK, autoKnowledgeMinScore, autoKnowledgeMaxChars, autoKnowledgeCollections } = settings().knowledge;
    if (query.trim() === '') return null;
    const whole = await fullTexts(freshDocs, autoKnowledgeMaxChars * FULL_TEXT_SHARE);
    const wholeIds = new Set(whole.map((e) => e.docId));
    const entries: Entry[] = [...whole];
    const vector = await queryVector(query);
    if (vector !== null) {
      const chosen = collections ?? autoKnowledgeCollections;
      const names = (chosen.includes('*') ? store.names() : chosen).filter((name) => store.has(name));
      const slots = Math.max(autoKnowledgeTopK - entries.length, 0);
      const relevant = (hits: SearchHit[]): Entry[] => hits.filter((h) => h.score >= autoKnowledgeMinScore).map(toEntry);
      const own = relevant(sessionHits(vector, sessionDocs.filter((d) => !wholeIds.has(d.docId)), slots)).slice(0, slots);
      const seen = new Set([...entries, ...own].map(keyOf));
      const others = names.length === 0 ? [] : relevant(store.searchByVector(vector, names, slots + own.length)).filter((e) => !seen.has(keyOf(e)) && !wholeIds.has(e.docId));
      entries.push(...own, ...others.slice(0, slots - own.length));
    }
    const kept = withinBudget(entries, autoKnowledgeMaxChars);
    return kept.length === 0 ? null : formatBlock(kept);
  };
}
