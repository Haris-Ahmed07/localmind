import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { chunkText } from './chunk.js';
import { KnowledgeStore } from './store.js';
import { cosine, topK } from './vectors.js';

describe('chunkText', () => {
  it('returns one chunk for short text and nothing for empty text', () => {
    expect(chunkText('hello world')).toEqual(['hello world']);
    expect(chunkText('   ')).toEqual([]);
  });

  it('splits long text with overlap and covers all of it', () => {
    const text = Array.from({ length: 400 }, (_v, i) => `Sentence number ${i} is here.`).join(' ');
    const chunks = chunkText(text, { chunkTokens: 100, overlapTokens: 20 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(400);
    const lastWords = chunks[0]?.split(' ').slice(-3).join(' ') ?? '';
    expect(chunks[1]).toContain(lastWords);
    expect(chunks.at(-1)).toContain('number 399');
  });
});

describe('vector search', () => {
  it('computes cosine similarity', () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([1, 2], [1])).toBe(0);
  });

  it('ranks the closest items first', () => {
    const items = [{ id: 'a', v: [1, 0] }, { id: 'b', v: [0.9, 0.1] }, { id: 'c', v: [0, 1] }];
    expect(topK(items, (i) => i.v, [1, 0], 2).map((r) => r.item.id)).toEqual(['a', 'b']);
  });
});

describe('KnowledgeStore', () => {
  // A fake embedder: the vector counts the letters a, b, c.
  const embed = async (texts: string[]): Promise<number[][]> =>
    texts.map((t) => ['a', 'b', 'c'].map((letter) => t.toLowerCase().split(letter).length - 1));

  it('stores documents and finds the best chunk', async () => {
    const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k'));
    await store.create('notes');
    await store.addDocument('notes', 'a.txt', 'aaaa aaa aa', embed);
    await store.addDocument('notes', 'b.txt', 'bbbb bbb bb', embed);
    const hits = await store.search('bbb', ['notes'], 1, embed);
    expect(hits[0]?.document).toBe('b.txt');
    expect(store.list()).toEqual([{ name: 'notes', documents: 2, chunks: 2 }]);
  });

  it('survives a restart and deletes documents', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k');
    const store = new KnowledgeStore(dir);
    await store.create('notes');
    const doc = await store.addDocument('notes', 'a.txt', 'aaa', embed);
    const again = new KnowledgeStore(dir);
    expect(again.documents('notes')).toHaveLength(1);
    await again.removeDocument('notes', doc.id);
    expect(again.list()[0]?.chunks).toBe(0);
  });

  it('rejects Windows reserved names, also with different case', async () => {
    const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k'));
    for (const name of ['con', 'PRN', 'Aux', 'nul', 'com1', 'LPT9']) await expect(store.create(name), name).rejects.toThrow(/reserved/);
    await expect(store.create('console')).resolves.toBeDefined();
  });

  it('does not bring back a collection that was removed while the embedding ran', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k');
    const store = new KnowledgeStore(dir);
    await store.create('notes');
    const slowEmbed = async (texts: string[]): Promise<number[][]> => {
      await store.remove('notes');
      return embed(texts);
    };
    await expect(store.addDocument('notes', 'a.txt', 'aaa', slowEmbed)).rejects.toMatchObject({ status: 404 });
    expect(existsSync(path.join(dir, 'notes.json'))).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it('keeps both documents when two uploads run at the same time', async () => {
    const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k'));
    await store.create('notes');
    await Promise.all([store.addDocument('notes', 'a.txt', 'aaa', embed), store.addDocument('notes', 'b.txt', 'bbb', embed)]);
    expect(store.list()).toEqual([{ name: 'notes', documents: 2, chunks: 2 }]);
  });

  it('rejects bad names', async () => {
    const store = new KnowledgeStore(path.join(mkdtempSync(path.join(tmpdir(), 'kb-')), 'k'));
    await expect(store.create('../evil')).rejects.toThrow();
  });
});
