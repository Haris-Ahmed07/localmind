import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ChatStore, EMPTY_SESSION, prefixFingerprint, type Chat } from '../chats.js';
import { DEFAULT_SETTINGS } from '../harness/settings.js';
import { MemoryStore } from '../memory/store.js';
import { PresetStore } from '../presets.js';
import { parseProjectInput, ProjectStore } from '../projects.js';
import { SessionService, windowFor } from './sessionService.js';
import { createMemoryTools } from './tools/knowledgeTools.js';
import type { ToolContext } from './tools/types.js';

const ROLE = 'You are a careful doctor.';

function setup(embed: (texts: string[]) => Promise<number[][]> = async () => { throw new Error('no embedding model'); }) {
  const dir = mkdtempSync(path.join(tmpdir(), 'project-session-'));
  const chats = new ChatStore(path.join(dir, 'chats'));
  const presets = new PresetStore(path.join(dir, 'presets.json'));
  const memory = new MemoryStore(path.join(dir, 'memory.json'));
  const projects = new ProjectStore(path.join(dir, 'projects.json'));
  const sessions = new SessionService({ chats, settings: () => DEFAULT_SETTINGS, presets, memory, projects, embed, ollamaUrl: 'http://127.0.0.1:1' });
  return { chats, presets, memory, projects, sessions, embed };
}

const chatOf = (messages: string[], projectId?: string, extra: Partial<Chat> = {}): Chat => ({
  id: '33333333-3333-4333-8333-333333333333', title: 't', model: 'm', createdAt: 'a', updatedAt: 'a', settings: {},
  messages: messages.map((content, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content, createdAt: `t${index}` })),
  ...(projectId && { projectId }), ...extra,
});

describe('project system prompt', () => {
  it('uses the project role as the system prompt, before instructions, memories, summary and messages', async () => {
    const { sessions, projects, memory } = setup();
    await memory.setInstructions('Be brief.');
    const project = await projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: `  ${ROLE}  ` }));
    const base = chatOf(['hello', 'hi', 'how are you'], project.id);
    const chat = {
      ...base,
      session: {
        ...EMPTY_SESSION, memories: ['User is 40'], summary: 'They talked about sleep.', summarizedCount: 2,
        summaryFingerprint: prefixFingerprint(base.messages, 2), instructions: 'Use metric units.',
      },
    };
    const prompt = sessions.buildPrompt(chat, 'm');
    const system = String(prompt[0]?.content);
    expect(prompt[0]?.role).toBe('system');
    expect(system.startsWith(ROLE)).toBe(true);
    const order = ['# Instructions', '# Memories', '# Summary so far'].map((heading) => system.indexOf(heading));
    expect(order.every((position) => position > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(system.indexOf(ROLE)).toBeLessThan(order[0] ?? 0);
    expect(system).toContain('Be brief.\n\nUse metric units.');
    expect(prompt.slice(1).map((m) => m.content)).toEqual(['how are you']);
  });

  it('keeps the first message the same while the chat grows, so the KV cache prefix stays', async () => {
    const { sessions, projects } = setup();
    const project = await projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: ROLE }));
    const session = { ...EMPTY_SESSION, memories: ['User is 40'] };
    const first = sessions.buildPrompt(chatOf(['q1'], project.id, { session }), 'm');
    const later = sessions.buildPrompt(chatOf(['q1', 'a1', 'q2', 'a2', 'q3'], project.id, { session }), 'm');
    expect(later[0]).toEqual(first[0]);
    expect(later.slice(1, 2)).toEqual(first.slice(1));
  });

  it('changes the first message only when the user edits the role', async () => {
    const { sessions, projects } = setup();
    const project = await projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: ROLE }));
    const before = sessions.buildPrompt(chatOf(['q'], project.id), 'm')[0];
    await projects.update(project.id, parseProjectInput({ name: 'Renamed', description: 'new text', systemPrompt: ROLE }));
    expect(sessions.buildPrompt(chatOf(['q'], project.id), 'm')[0]).toEqual(before);
    await projects.update(project.id, parseProjectInput({ name: 'Renamed', systemPrompt: 'Another role.' }));
    expect(sessions.buildPrompt(chatOf(['q'], project.id), 'm')[0]?.content).toBe('Another role.');
  });

  it('lets the chat own system text win over the project, and the project win over the model preset', async () => {
    const { sessions, projects, presets } = setup();
    await presets.set('m', { system: 'Preset system.' });
    const project = await projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: ROLE }));
    expect(sessions.systemPrompt(chatOf(['q'], project.id, { settings: { system: 'Chat system.' } }), 'm')).toBe('Chat system.');
    expect(sessions.systemPrompt(chatOf(['q'], project.id), 'm')).toBe(ROLE);
    expect(sessions.systemPrompt(chatOf(['q']), 'm')).toBe('Preset system.');
    const empty = await projects.create(parseProjectInput({ name: 'No role' }));
    expect(sessions.systemPrompt(chatOf(['q'], empty.id), 'm')).toBe('Preset system.');
  });

  it('treats a chat in a deleted project as a plain chat', async () => {
    const { sessions, projects } = setup();
    const project = await projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: ROLE }));
    await projects.remove(project.id);
    expect(sessions.buildPrompt(chatOf(['q'], project.id), 'm')).toEqual([{ role: 'user', content: 'q' }]);
  });
});

describe('project defaults for the context window', () => {
  it('ranks request options, then chat settings, then project options, then the preset', async () => {
    const { presets } = setup();
    await presets.set('m', { options: { num_ctx: 1000 } });
    const chat = chatOf(['q'], undefined, { settings: { options: { num_ctx: 3000 } } });
    expect(windowFor(chat, 'm', presets, {}, { num_ctx: 2000 }).numCtx).toBe(3000);
    expect(windowFor(chatOf(['q']), 'm', presets, {}, { num_ctx: 2000 }).numCtx).toBe(2000);
    expect(windowFor(chatOf(['q']), 'm', presets, { num_ctx: 4000 }, { num_ctx: 2000 }).numCtx).toBe(4000);
    expect(windowFor(chatOf(['q']), 'm', presets).numCtx).toBe(1000);
  });

  it('reports the project window in the context info', async () => {
    const { sessions, projects } = setup();
    const project = await projects.create(parseProjectInput({ name: 'Big', options: { num_ctx: 16_384 } }));
    expect(sessions.context(chatOf(['q'], project.id), 'm').numCtx).toBe(16_384);
  });
});

describe('memory scope', () => {
  it('stores the project id with a memory and filters searches by it', async () => {
    const { memory } = setup();
    await memory.add('likes tea', undefined, { source: 'auto' });
    await memory.add('has a cough', undefined, { source: 'auto', projectId: 'p1' });
    await memory.add('takes vitamin d', [1, 0], { source: 'auto', projectId: 'p2' });
    expect(memory.searchByVector([1, 0], 10)).toEqual([]);
    expect(memory.recent(10).map((m) => m.text)).toEqual(['likes tea']);
    expect(memory.list().length).toBe(3);
    expect(memory.recent(10, 'p1').map((m) => m.text)).toEqual(['has a cough']);
    expect(memory.searchByText('cough tea vitamin', 10, 'p1').map((m) => m.text)).toEqual(['has a cough']);
    expect(memory.searchByText('cough tea', 10).map((m) => m.text)).toEqual(['likes tea']);
    expect(memory.searchByVector([1, 0], 10, 'p1')).toEqual([]);
    expect(memory.searchByVector([1, 0], 10, 'p2').map((m) => m.text)).toEqual(['takes vitamin d']);
    expect(memory.list().find((m) => m.text === 'has a cough')?.projectId).toBe('p1');
  });

  it('picks only the memories of the project for the scope "project", and only the global ones without a project"', async () => {
    const { sessions, memory } = setup();
    await memory.add('global fact', undefined, { source: 'auto' });
    await memory.add('project fact', undefined, { source: 'auto', projectId: 'p1' });
    expect(await sessions.pickMemories('anything', 'p1')).toEqual(['project fact']);
    expect((await sessions.pickMemories('anything')).sort()).toEqual(['global fact']);
  });

  it('tags saved memories with the project and searches the project only in the scope "project"', async () => {
    const { memory, embed } = setup(async (texts) => texts.map((text) => (/dog|pets/.test(text) ? [1, 0] : [0, 1])));
    const [save, search] = createMemoryTools(memory, embed);
    const context = (scope: 'global' | 'project'): ToolContext => ({
      signal: new AbortController().signal, collections: [], runState: { webContentRead: false }, project: { id: 'p1', memoryScope: scope },
    });
    await memory.add('old global fact', [0.8, 0.6], { source: 'auto' });
    expect(await save?.run({ fact: 'user has a dog' }, context('project'))).toBe('Saved.');
    expect(memory.list().find((m) => m.text === 'user has a dog')?.projectId).toBe('p1');
    expect(await search?.run({ query: 'pets' }, context('project'))).toBe('- user has a dog');
    expect(String(await search?.run({ query: 'pets' }, context('global')))).toContain('old global fact');
  });

  it('writes and reads by scope: project tags, global stays untagged, off does nothing', async () => {
    const { memory, embed } = setup();
    const [save, search] = createMemoryTools(memory, embed);
    const context = (scope: 'global' | 'project' | 'off'): ToolContext => ({
      signal: new AbortController().signal, collections: [], runState: { webContentRead: false }, project: { id: 'p1', memoryScope: scope },
    });
    expect(await save?.run({ fact: 'global scope fact' }, context('global'))).toBe('Saved.');
    expect(await save?.run({ fact: 'project scope fact' }, context('project'))).toBe('Saved.');
    expect(String(await save?.run({ fact: 'off scope fact' }, context('off')))).toContain('turned off');
    const byText = (text: string) => memory.list().find((m) => m.text === text);
    expect(byText('global scope fact')?.projectId).toBeUndefined();
    expect(byText('project scope fact')?.projectId).toBe('p1');
    expect(byText('off scope fact')).toBeUndefined();
    expect(await search?.run({ query: 'scope fact' }, context('global'))).toBe('- global scope fact');
    expect(await search?.run({ query: 'scope fact' }, context('project'))).toBe('- project scope fact');
    expect(String(await search?.run({ query: 'scope fact' }, context('off')))).toContain('turned off');
  });
});
