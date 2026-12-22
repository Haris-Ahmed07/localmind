import { describe, expect, it } from 'vitest';
import type { SavedPrompt } from './promptApi.js';
import { buildSlashItems, filterSlashItems, insertPrompt, slashQuery } from './slash.js';

const prompt = (command: string, name: string, text = 'Text', tags: string[] = []): SavedPrompt => ({ id: command, command, name, text, tags, createdAt: '', updatedAt: '' });
const items = buildSlashItems([
  prompt('/summarize', 'Summarize', 'Summarize this', ['writing']),
  prompt('/urdu', 'Translate to Urdu', 'Translate', ['translate']),
  prompt('/email', 'Write an email', 'Email', ['writing', 'mail']),
]);
const commands = (query: string): string[] => filterSlashItems(items, query).map((item) => item.command);

describe('slashQuery', () => {
  it('opens only while the first word starts with a slash', () => {
    expect(slashQuery('/', 1)).toBe('');
    expect(slashQuery('/Sum', 4)).toBe('sum');
    expect(slashQuery('/sum', 2)).toBe('s');
    expect(slashQuery('hello /sum', 10)).toBeNull();
    expect(slashQuery('/sum now', 8)).toBeNull();
    expect(slashQuery('/sum\nnext', 9)).toBeNull();
    expect(slashQuery('/sum', 0)).toBeNull();
    expect(slashQuery('', 0)).toBeNull();
  });
});

describe('filterSlashItems', () => {
  it('shows everything for an empty query, with /compact first', () => {
    expect(commands('')).toEqual(['/compact', '/email', '/summarize', '/urdu']);
  });

  it('ranks a command prefix before a name or tag match', () => {
    expect(commands('s')).toEqual(['/summarize', '/urdu']);
    expect(commands('co')).toEqual(['/compact']);
  });

  it('matches names and tags', () => {
    expect(commands('urdu')).toEqual(['/urdu']);
    expect(commands('translate')).toEqual(['/urdu']);
    expect(commands('mail')).toEqual(['/email']);
  });

  it('gives nothing for a query that matches no command', () => {
    expect(commands('zzz')).toEqual([]);
  });
});

describe('insertPrompt', () => {
  it('puts the cursor at {{input}} and removes the marker', () => {
    expect(insertPrompt('Fix this: {{input}} thanks', '')).toEqual({ text: 'Fix this:  thanks', caret: 10 });
  });

  it('puts the cursor at the end when there is no {{input}}', () => {
    expect(insertPrompt('Say hello', '')).toEqual({ text: 'Say hello', caret: 9 });
  });

  it('fills {{selection}} and keeps the cursor after it', () => {
    const result = insertPrompt('Summarize:\n{{selection}}\n{{input}}', 'the text');
    expect(result.text).toBe('Summarize:\nthe text\n');
    expect(result.caret).toBe(result.text.length);
  });

  it('uses the first {{input}} for the cursor and removes the others', () => {
    expect(insertPrompt('a{{input}}b{{input}}c', '')).toEqual({ text: 'abc', caret: 1 });
  });

  it('does not treat a marker inside the selected text as a placeholder', () => {
    expect(insertPrompt('{{selection}}|{{input}}', 'x {{input}} y')).toEqual({ text: 'x {{input}} y|', caret: 14 });
  });
});
