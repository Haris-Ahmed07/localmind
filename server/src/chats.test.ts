import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ChatNotFoundError, ChatStore, ChatValidationError, chatToMarkdown, EMPTY_SESSION, isChatId, MAX_CHAT_BYTES, NO_PROJECT, parseChatInput, parseProjectId, prefixFingerprint, reconcileSession,
  type Chat,
} from './chats.js';

const newStore = (): ChatStore => new ChatStore(path.join(mkdtempSync(path.join(tmpdir(), 'chats-')), 'chats'));
const input = (title: string, content = 'hello') =>
  parseChatInput({ title, model: 'qwen3:4b', settings: { system: 's' }, messages: [{ role: 'user', content }] });

describe('ChatStore', () => {
  it('creates, reads and updates a chat', async () => {
    const store = newStore();
    const chat = await store.create(input('First'));
    expect(isChatId(chat.id)).toBe(true);
    expect((await store.get(chat.id)).messages[0]?.content).toBe('hello');
    const updated = await store.update(chat.id, input('Renamed', 'changed'));
    expect(updated.createdAt).toBe(chat.createdAt);
    expect(updated.messages[0]?.content).toBe('changed');
    expect((await store.rename(chat.id, 'Again')).title).toBe('Again');
  });

  it('keeps the sources of an answer when the page saves the history', () => {
    const source = { n: 1, collection: 'docs', docId: 'd1', name: 'a.pdf', chunk: 2, score: 0.8 };
    const parsed = parseChatInput({ model: 'm', messages: [{ role: 'assistant', content: 'x [1]', sources: [source, { n: 'bad' }] }] });
    expect(parsed.messages[0]?.sources).toEqual([source]);
  });

  it('saves the alternatives of an answer and gives them back', async () => {
    const store = newStore();
    const alternative = { model: 'llama3', content: 'other answer', thinking: 'hmm', stats: { evalCount: 5 } };
    const chat = await store.create(parseChatInput({ model: 'qwen3', messages: [{ role: 'assistant', content: 'chosen', alternatives: [alternative] }] }));
    expect((await store.get(chat.id)).messages[0]?.alternatives).toEqual([alternative]);
    // The page saves the whole history again. The alternatives must survive.
    const saved = await store.update(chat.id, parseChatInput({ model: 'qwen3', messages: (await store.get(chat.id)).messages }));
    expect(saved.messages[0]?.alternatives).toEqual([alternative]);
  });

  it('rejects bad alternatives', () => {
    const bad = (alternatives: unknown): unknown => parseChatInput({ model: 'm', messages: [{ role: 'assistant', content: 'x', alternatives }] });
    expect(() => bad('no')).toThrow(ChatValidationError);
    expect(() => bad([{ content: 'no model' }])).toThrow(ChatValidationError);
    expect(() => bad([{ model: 'a', content: '1' }, { model: 'b', content: '2' }, { model: 'c', content: '3' }])).toThrow(ChatValidationError);
  });

  it('lists newest first and searches titles and message text', async () => {
    const store = newStore();
    await store.create(input('Alpha', 'about dragons'));
    await new Promise((r) => setTimeout(r, 5));
    await store.create(input('Beta', 'about cats'));
    expect((await store.list('', 10, 0)).items.map((c) => c.title)).toEqual(['Beta', 'Alpha']);
    expect((await store.list('DRAGON', 10, 0)).items.map((c) => c.title)).toEqual(['Alpha']);
    expect((await store.list('beta', 10, 0)).total).toBe(1);
    expect((await store.list('', 1, 1)).items.map((c) => c.title)).toEqual(['Alpha']);
  });

  it('reloads the index at startup', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'chats-')), 'chats');
    await new ChatStore(dir).create(input('Saved'));
    expect((await new ChatStore(dir).list('', 10, 0)).total).toBe(1);
  });

  it('deletes one chat and all chats', async () => {
    const store = newStore();
    const chat = await store.create(input('A'));
    await store.create(input('B'));
    await store.remove(chat.id);
    await expect(store.get(chat.id)).rejects.toBeInstanceOf(ChatNotFoundError);
    expect(await store.removeAll()).toBe(1);
    expect((await store.list('', 10, 0)).total).toBe(0);
  });

  it('rejects bad ids and path traversal', async () => {
    const store = newStore();
    await expect(store.get('../../etc/passwd')).rejects.toBeInstanceOf(ChatValidationError);
    await expect(store.remove('not-a-uuid')).rejects.toBeInstanceOf(ChatValidationError);
  });

  it('rejects a chat over the size limit', async () => {
    const store = newStore();
    const big = { title: 't', model: 'm', settings: {}, messages: [{ role: 'user' as const, content: 'x'.repeat(MAX_CHAT_BYTES), createdAt: '' }] };
    await expect(store.create(big)).rejects.toBeInstanceOf(ChatValidationError);
  });
});

describe('parseChatInput and export', () => {
  it('validates the shape', () => {
    expect(() => parseChatInput({ model: 'm', messages: [{ role: 'bot', content: 'x' }] })).toThrow(ChatValidationError);
    expect(() => parseChatInput({ model: 'm', messages: 'no' })).toThrow(ChatValidationError);
    expect(() => parseChatInput({ model: 5, messages: [] })).toThrow(ChatValidationError);
  });

  it('exports thinking inside a collapsed details block', () => {
    const chat = parseChatInput({ title: 'T', model: 'm', messages: [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'answer', thinking: 'my reasoning' }] });
    const markdown = chatToMarkdown({ ...chat, id: 'x', createdAt: 'now', updatedAt: 'now' });
    expect(markdown).toContain('<details><summary>Thinking</summary>\n\nmy reasoning\n\n</details>');
    expect(markdown).toContain('## Assistant');
    expect(markdown.indexOf('</details>')).toBeLessThan(markdown.indexOf('answer'));
  });

  it('exports markdown', async () => {
    const store = newStore();
    const chat = await store.create(input('Export me'));
    expect(chatToMarkdown(chat)).toContain('# Export me');
    expect(chatToMarkdown(chat)).toContain('## User');
  });
});

describe('summary fingerprint', () => {
  const SUMMARIZED = 4;
  const messages = Array.from({ length: 6 }, (_v, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `message ${i}` }));

  /** A chat whose first 4 messages are folded into a summary. */
  async function summarizedChat(store: ChatStore): Promise<Chat> {
    const chat = await store.create(parseChatInput({ title: 't', model: 'm', messages }));
    return store.persist({
      ...chat,
      session: { ...EMPTY_SESSION, summary: 'sum', summarizedCount: SUMMARIZED, compactions: [{ at: SUMMARIZED, createdAt: 'x' }], summaryFingerprint: prefixFingerprint(chat.messages, SUMMARIZED), memories: ['kept'] },
    });
  }
  const withMessages = (chat: Chat, change: (list: Chat['messages']) => Chat['messages']) => parseChatInput({ ...chat, messages: change(chat.messages) });

  it('keeps the summary when only messages after the summarized range change', async () => {
    const store = newStore();
    const chat = await summarizedChat(store);
    const updated = await store.update(chat.id, withMessages(chat, (list) => list.map((m, i) => (i === SUMMARIZED ? { ...m, content: 'edited' } : m))));
    expect(updated.session?.summary).toBe('sum');
    expect(updated.session?.summarizedCount).toBe(SUMMARIZED);
  });

  it('drops the summary when a message inside the summarized range is deleted', async () => {
    const store = newStore();
    const chat = await summarizedChat(store);
    const updated = await store.update(chat.id, withMessages(chat, (list) => list.filter((_m, i) => i !== 1)));
    expect(updated.session).toMatchObject({ summary: '', summarizedCount: 0, compactions: [], memories: ['kept'] });
  });

  it('drops the summary when a message inside the summarized range is edited', async () => {
    const store = newStore();
    const chat = await summarizedChat(store);
    const updated = await store.update(chat.id, withMessages(chat, (list) => list.map((m, i) => (i === 0 ? { ...m, content: 'message X' } : m))));
    expect(updated.session?.summary).toBe('');
  });

  it('drops the summary when the last summarized message (index S-1) is edited', async () => {
    const store = newStore();
    const chat = await summarizedChat(store);
    const updated = await store.update(chat.id, withMessages(chat, (list) => list.map((m, i) => (i === SUMMARIZED - 1 ? { ...m, content: 'message 3!' } : m))));
    expect(updated.session).toMatchObject({ summary: '', summarizedCount: 0 });
  });

  it('drops the summary of a stored session that has no fingerprint', () => {
    const chat = { messages: parseChatInput({ title: 't', model: 'm', messages }).messages };
    expect(reconcileSession({ ...EMPTY_SESSION, summary: 'old', summarizedCount: SUMMARIZED }, chat.messages).summary).toBe('');
  });
});

describe('ChatStore.mutate', () => {
  it('applies two parallel changes without losing one', async () => {
    const store = newStore();
    const chat = await store.create(input('Counter'));
    await Promise.all([
      store.mutate(chat.id, (latest) => ({ ...latest, title: `${latest.title}+a` })),
      store.mutate(chat.id, (latest) => ({ ...latest, title: `${latest.title}+b` })),
    ]);
    expect((await store.get(chat.id)).title).toBe('Counter+a+b');
  });

  it('rejects a chat that was removed', async () => {
    const store = newStore();
    const chat = await store.create(input('Gone'));
    await store.remove(chat.id);
    await expect(store.mutate(chat.id, (latest) => latest)).rejects.toBeInstanceOf(ChatNotFoundError);
  });
});

describe('chats in projects', () => {
  const PROJECT_A = '11111111-1111-4111-8111-111111111111';
  const PROJECT_B = '22222222-2222-4222-8222-222222222222';

  it('moves a chat into a project and out again, and lists by project', async () => {
    const store = newStore();
    const inside = await store.create(input('Inside'), PROJECT_A);
    const plain = await store.create(input('Plain'));
    expect((await store.get(inside.id)).projectId).toBe(PROJECT_A);
    expect((await store.list('', 10, 0, PROJECT_A)).items.map((c) => c.title)).toEqual(['Inside']);
    expect((await store.list('', 10, 0, NO_PROJECT)).items.map((c) => c.title)).toEqual(['Plain']);
    expect((await store.list('', 10, 0)).total).toBe(2);

    await store.setProject(plain.id, PROJECT_B);
    expect(store.idsInProject(PROJECT_B)).toEqual([plain.id]);
    expect((await store.list('', 10, 0, PROJECT_B)).items[0]?.projectId).toBe(PROJECT_B);
    await store.setProject(plain.id, null);
    expect((await store.get(plain.id)).projectId).toBeUndefined();
    expect(store.idsInProject(PROJECT_B)).toEqual([]);
  });

  it('treats a chat of a missing project as a plain chat', async () => {
    const store = newStore();
    await store.create(input('Dangling'), PROJECT_A);
    await store.create(input('Live'), PROJECT_B);
    const exists = (id: string): boolean => id === PROJECT_B;
    expect((await store.list('', 10, 0, NO_PROJECT, exists)).items.map((c) => c.title)).toEqual(['Dangling']);
    expect((await store.list('', 10, 0, NO_PROJECT, exists)).items[0]?.projectId).toBeUndefined();
    expect((await store.list('', 10, 0, PROJECT_A, exists)).total).toBe(0);
    expect((await store.list('', 10, 0, PROJECT_B, exists)).total).toBe(1);
  });

  it('keeps the project when the page saves the history again', async () => {
    const store = newStore();
    const chat = await store.create(input('Inside'), PROJECT_A);
    const updated = await store.update(chat.id, input('Renamed', 'changed'));
    expect(updated.projectId).toBe(PROJECT_A);
    expect((await store.rename(chat.id, 'Again')).projectId).toBe(PROJECT_A);
  });

  it('keeps the project after a restart', async () => {
    const dir = path.join(mkdtempSync(path.join(tmpdir(), 'chats-')), 'chats');
    await new ChatStore(dir).create(input('Inside'), PROJECT_A);
    expect((await new ChatStore(dir).list('', 10, 0, PROJECT_A)).total).toBe(1);
  });

  it('accepts only a UUID as project id', () => {
    expect(parseProjectId(undefined)).toBeUndefined();
    expect(parseProjectId(PROJECT_A)).toBe(PROJECT_A);
    expect(() => parseProjectId('doctor')).toThrow(ChatValidationError);
  });
});
