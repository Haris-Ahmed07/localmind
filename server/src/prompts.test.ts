import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { normalizeCommand, parsePromptInput, parsePromptMap, PromptStore, PromptValidationError, STARTER_PROMPTS } from './prompts.js';

const newStore = (): { store: PromptStore; file: string } => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'prompts-')), 'prompts.json');
  return { store: new PromptStore(file), file };
};
const input = (command: string) => parsePromptInput({ name: 'Name', command, text: 'Do this: {{input}}', tags: ['a'] });

describe('parsePromptInput', () => {
  it('cleans the command, the name and the tags', () => {
    const prompt = parsePromptInput({ name: '  Sum  ', command: 'Summarize', text: 'x', tags: [' Writing ', 'writing', 'Code'] });
    expect(prompt).toEqual({ name: 'Sum', command: '/summarize', text: 'x', tags: ['writing', 'code'] });
  });

  it('rejects a bad command', () => {
    for (const command of ['/', '/has space', '/a/b', '/' + 'x'.repeat(40), '/compact', 'Compact', 5, undefined]) {
      expect(() => normalizeCommand(command), String(command)).toThrow(PromptValidationError);
    }
  });

  it('rejects empty or long fields and bad tags', () => {
    const base = { name: 'N', command: '/n', text: 't' };
    expect(() => parsePromptInput({ ...base, name: ' ' })).toThrow(PromptValidationError);
    expect(() => parsePromptInput({ ...base, text: '' })).toThrow(PromptValidationError);
    expect(() => parsePromptInput({ ...base, text: 'x'.repeat(20_001) })).toThrow(PromptValidationError);
    expect(() => parsePromptInput({ ...base, tags: 'a' })).toThrow(PromptValidationError);
    expect(() => parsePromptInput({ ...base, tags: [1] })).toThrow(PromptValidationError);
    expect(() => parsePromptInput({ ...base, tags: Array.from({ length: 11 }, (_v, i) => `t${i}`) })).toThrow(PromptValidationError);
    expect(() => parsePromptInput('no')).toThrow(PromptValidationError);
  });
});

describe('parsePromptMap', () => {
  it('accepts the starter prompts and rejects a wrong id', () => {
    const map = Object.fromEntries(STARTER_PROMPTS.map((prompt) => [prompt.id, prompt]));
    expect(parsePromptMap(map).size).toBe(STARTER_PROMPTS.length);
    const [first] = STARTER_PROMPTS;
    expect(() => parsePromptMap({ [first?.id ?? '']: { ...first, id: '11111111-1111-4111-8111-111111111111' } })).toThrow(PromptValidationError);
    expect(() => parsePromptMap([])).toThrow(PromptValidationError);
    expect(() => parsePromptMap({ nope: first })).toThrow(PromptValidationError);
  });
});

describe('PromptStore', () => {
  it('starts with the starter prompts', () => {
    const commands = newStore().store.list().map((prompt) => prompt.command);
    expect(commands).toEqual(expect.arrayContaining(['/summarize', '/urdu', '/explain', '/grammar', '/email', '/bullets']));
  });

  it('creates, updates and removes, and keeps the change after a restart', async () => {
    const { store, file } = newStore();
    const created = await store.create(input('/mine'));
    const updated = await store.update(created.id, { ...input('/mine2'), name: 'Renamed' });
    expect(updated).toMatchObject({ id: created.id, name: 'Renamed', command: '/mine2', createdAt: created.createdAt });
    expect(new PromptStore(file).list().map((prompt) => prompt.command)).toContain('/mine2');
    await store.remove(created.id);
    expect(new PromptStore(file).list().map((prompt) => prompt.command)).not.toContain('/mine2');
    await expect(store.remove(created.id)).rejects.toMatchObject({ status: 404 });
  });

  it('refuses a second prompt with the same command but lets a prompt keep its own', async () => {
    const { store } = newStore();
    await expect(store.create(input('/summarize'))).rejects.toMatchObject({ status: 409 });
    const own = (await store.create(input('/mine')));
    await expect(store.update(own.id, { ...input('/mine'), name: 'Again' })).resolves.toMatchObject({ name: 'Again' });
  });

  it('keeps both of two parallel creates', async () => {
    const { store } = newStore();
    const before = store.list().length;
    await Promise.all([store.create(input('/one')), store.create(input('/two'))]);
    expect(store.list()).toHaveLength(before + 2);
  });
});
