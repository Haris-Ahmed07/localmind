import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AttachedDoc, ChatMessage } from '../chats.js';
import { DEFAULT_SETTINGS, validateSettings, type HarnessSettings } from '../harness/settings.js';
import { createAutoKnowledge, freshAttachments, injectKnowledge } from './autoKnowledge.js';
import { createEmbeddingModelSelector } from './embeddingModel.js';
import type { Embedder } from './embed.js';
import { KnowledgeStore } from './store.js';

// Dimensions: apple, pear, plum. A text with none of them has no direction.
const embed: Embedder = async (texts) => texts.map((t) => ['apple', 'pear', 'plum'].map((w) => t.toLowerCase().split(w).length - 1));

function setup(knowledge: Partial<HarnessSettings['knowledge']> = {}) {
  const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'ak-')), 'k'));
  let settings: HarnessSettings = { ...DEFAULT_SETTINGS, knowledge: { ...DEFAULT_SETTINGS.knowledge, ...knowledge } };
  const search = createAutoKnowledge({ store, embed, settings: () => settings });
  return { store, search, set: (next: Partial<HarnessSettings['knowledge']>) => { settings = { ...settings, knowledge: { ...settings.knowledge, ...next } }; } };
}

const attached = (docId: string, name: string, collection = 'chat-uploads', uploadedAt = '2026-01-02T00:00:00Z'): AttachedDoc => ({ docId, collection, name, uploadedAt });

describe('auto knowledge search', () => {
  it('puts the files of the session before other collections, and numbers the sources', async () => {
    const { store, search } = setup({ autoKnowledgeCollections: ['library'] });
    await store.create('chat-uploads');
    await store.create('library');
    const mine = await store.addDocument('chat-uploads', 'mine.txt', 'apple apple pear', embed);
    await store.addDocument('library', 'other.txt', 'apple apple apple', embed);
    const result = await search({ query: 'apple', sessionDocs: [attached(mine.id, 'mine.txt')], freshDocs: [] });
    expect(result?.sources.map((s) => [s.n, s.name])).toEqual([[1, 'mine.txt'], [2, 'other.txt']]);
    expect(result?.block).toContain('[1] mine.txt (chunk 1)');
    expect(result?.block).toContain('[2] other.txt (chunk 1)');
  });

  it('drops passages under the minimum score', async () => {
    const { store, search } = setup({ autoKnowledgeCollections: ['chat-uploads'], autoKnowledgeMinScore: 0.8 });
    await store.create('chat-uploads');
    await store.addDocument('chat-uploads', 'close.txt', 'apple apple apple pear', embed);
    await store.addDocument('chat-uploads', 'far.txt', 'pear pear pear apple plum plum', embed);
    const result = await search({ query: 'apple', sessionDocs: [], freshDocs: [] });
    expect(result?.sources.map((s) => s.name)).toEqual(['close.txt']);
    expect(await search({ query: 'banana', sessionDocs: [], freshDocs: [] })).toBeNull();
  });

  it('keeps at most topK passages and cuts the text to the character budget', async () => {
    const { store, search, set } = setup({ autoKnowledgeCollections: ['*'], autoKnowledgeTopK: 2, autoKnowledgeMaxChars: 1000 });
    await store.create('a');
    for (const name of ['1.txt', '2.txt', '3.txt']) await store.addDocument('a', name, `apple ${'x'.repeat(594)}`, embed);
    const result = await search({ query: 'apple', sessionDocs: [], freshDocs: [] });
    expect(result?.sources).toHaveLength(2);
    // 600 characters fit. The second passage is cut to the 400 that are left.
    expect(result?.block.match(/x{20,}/g)?.map((run) => run.length)).toEqual([594, 394]);
    set({ autoKnowledgeMaxChars: 700 });
    // Only 100 characters are left for a second passage. That is too little to keep.
    expect((await search({ query: 'apple', sessionDocs: [], freshDocs: [] }))?.sources).toHaveLength(1);
  });

  it('inserts the whole text of a fresh file when it fits in 30% of the budget, chunks otherwise', async () => {
    const { store, search } = setup({ autoKnowledgeMaxChars: 1000, autoKnowledgeCollections: [] });
    await store.create('chat-uploads');
    const small = await store.addDocument('chat-uploads', 'small.txt', 'apple short note', embed);
    const big = await store.addDocument('chat-uploads', 'big.txt', `apple ${'y'.repeat(400)}`, embed);
    const whole = await search({ query: 'plum', sessionDocs: [attached(small.id, 'small.txt')], freshDocs: [attached(small.id, 'small.txt')] });
    expect(whole?.sources).toMatchObject([{ name: 'small.txt', chunk: null }]);
    expect(whole?.block).toContain('(full text)\napple short note');
    const chunks = await search({ query: 'apple', sessionDocs: [attached(big.id, 'big.txt')], freshDocs: [attached(big.id, 'big.txt')] });
    expect(chunks?.sources).toMatchObject([{ name: 'big.txt', chunk: 1 }]);
  });

  it('still gives the full text of a fresh file when no embedding model works', async () => {
    const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'ak-')), 'k'));
    await store.create('chat-uploads');
    const doc = await store.addDocument('chat-uploads', 'n.txt', 'apple note', null);
    const broken = createAutoKnowledge({ store, embed: async () => { throw Object.assign(new Error('no model'), { status: 400 }); }, settings: () => DEFAULT_SETTINGS });
    // A plain Error is not an HttpError, so it must reach the caller. A real HttpError does not.
    await expect(broken({ query: 'x', sessionDocs: [], freshDocs: [attached(doc.id, 'n.txt')] })).rejects.toThrow('no model');
    const { HttpError } = await import('../errors.js');
    const soft = createAutoKnowledge({ store, embed: async () => { throw new HttpError(400, 'No embedding model is set'); }, settings: () => DEFAULT_SETTINGS });
    expect((await soft({ query: 'x', sessionDocs: [], freshDocs: [attached(doc.id, 'n.txt')] }))?.sources).toMatchObject([{ chunk: null }]);
    expect(await soft({ query: 'x', sessionDocs: [], freshDocs: [] })).toBeNull();
  });

  it('ignores a collection that does not exist', async () => {
    const { search } = setup({ autoKnowledgeCollections: ['gone'] });
    expect(await search({ query: 'apple', sessionDocs: [], freshDocs: [] })).toBeNull();
  });
});

describe('injection into the latest user turn', () => {
  it('changes only the last user message', () => {
    const messages = [{ role: 'system', content: 'S' }, { role: 'user', content: 'one' }, { role: 'assistant', content: 'a' }, { role: 'user', content: 'two' }];
    const out = injectKnowledge(messages, '# Relevant knowledge\nx');
    expect(out.slice(0, 3)).toEqual(messages.slice(0, 3));
    expect(out[3]?.content).toBe('# Relevant knowledge\nx\n\n# Question\ntwo');
    expect(messages[3]?.content).toBe('two');
  });

  it('finds the files that came after the previous user message', () => {
    const msg = (role: 'user' | 'assistant', createdAt: string): ChatMessage => ({ role, content: 'x', createdAt });
    const messages = [msg('user', '2026-01-01T00:00:00Z'), msg('assistant', '2026-01-01T00:00:05Z'), msg('user', '2026-01-03T00:00:00Z')];
    const docs = [attached('old', 'old', 'c', '2025-12-31T00:00:03Z'), attached('new', 'new', 'c', '2026-01-02T00:00:00Z')];
    expect(freshAttachments(docs, messages).map((d) => d.docId)).toEqual(['new']);
    expect(freshAttachments(docs, messages.slice(0, 1)).map((d) => d.docId)).toEqual(['old', 'new']);
  });
});

describe('settings and embedding model choice', () => {
  it('has the documented defaults and validates the new values', () => {
    expect(DEFAULT_SETTINGS.knowledge).toEqual({
      autoKnowledge: true, autoKnowledgeCollections: ['chat-uploads'], autoKnowledgeTopK: 4, autoKnowledgeMinScore: 0.35, autoKnowledgeMaxChars: 6000, memoryNoteOnUpload: true,
    });
    expect(DEFAULT_SETTINGS.agent.embedOnCpu).toBe(true);
    expect(validateSettings({ knowledge: { autoKnowledgeCollections: ['*'] } }).knowledge.autoKnowledgeCollections).toEqual(['*']);
    expect(() => validateSettings({ knowledge: { autoKnowledgeCollections: ['../x'] } })).toThrow(/collection/);
    expect(() => validateSettings({ knowledge: { autoKnowledgeMinScore: 2 } })).toThrow(/minscore/i);
    expect(validateSettings({ knowledge: { autoKnowledgeTopK: 6 } }).knowledge.autoKnowledgeMinScore).toBe(0.35);
  });

  it('selects an embedding model once, only when none is set', async () => {
    let model = '';
    let now = 0;
    let picks = 0;
    const select = createEmbeddingModelSelector({
      ollamaUrl: 'http://x', current: () => model, select: async (m) => { model = m; }, now: () => now,
      pick: async () => { picks += 1; return picks === 1 ? null : 'bge-m3'; },
    });
    await select();
    expect(model).toBe('');
    await select();
    expect(picks).toBe(1);
    now = 61_000;
    await select();
    expect(model).toBe('bge-m3');
    await select();
    expect(picks).toBe(2);
  });
});
