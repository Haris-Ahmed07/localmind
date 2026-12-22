import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MCP_TOOL_PREFIX } from '../mcp/toolNames.js';
import { ChatStore, parseChatInput } from '../chats.js';
import { DEFAULT_SETTINGS } from '../harness/settings.js';
import type { RequestQueue } from '../harness/queue.js';
import { parseProjectInput, ProjectStore } from '../projects.js';
import { MemoryExtractor, parseFacts } from './extractor.js';
import { MemoryStore } from './store.js';

describe('parseFacts', () => {
  it('reads a JSON array and ignores text around it', () => {
    expect(parseFacts('Here you go:\n["User likes tea", "Project uses Rust"]\nDone.')).toEqual(['User likes tea', 'Project uses Rust']);
  });

  it('removes think blocks first, also an unfinished one', () => {
    expect(parseFacts('<think>maybe ["fake"]</think>["Real fact"]')).toEqual(['Real fact']);
    expect(parseFacts('<think>["fake"]')).toEqual([]);
  });

  it('returns nothing for bad output, and filters bad items', () => {
    expect(parseFacts('no json here')).toEqual([]);
    expect(parseFacts('[1, null, "ok fact", "x"]')).toEqual(['ok fact']);
    expect(parseFacts('{"a": 1}')).toEqual([]);
  });
});

describe('MemoryExtractor.run', () => {
  const settings = { ...DEFAULT_SETTINGS, context: { ...DEFAULT_SETTINGS.context, summarizerModel: 'fast' } };

  async function setup(memoryScope: 'global' | 'project' | 'off', toolName?: string) {
    const dir = mkdtempSync(path.join(tmpdir(), 'extractor-'));
    const chats = new ChatStore(path.join(dir, 'chats'));
    const projects = new ProjectStore(path.join(dir, 'projects.json'));
    const memory = new MemoryStore(path.join(dir, 'memory.json'));
    const project = await projects.create(parseProjectInput({ name: 'P', memoryScope }));
    const chat = await chats.create(parseChatInput({ title: 't', model: 'm', messages: [] }), project.id);
    const toolCalls = toolName ? [{ name: toolName, arguments: {}, result: 'x', ok: true }] : undefined;
    await chats.persist({
      ...chat,
      messages: [
        { role: 'user', content: 'hi', createdAt: 'a' },
        { role: 'assistant', content: 'I like tea', createdAt: 'b', ...(toolCalls && { toolCalls }) },
      ],
    });
    const acquire = vi.fn(async () => ({ release: () => undefined }));
    const extractor = new MemoryExtractor({
      chats, settings: () => settings, queue: { acquire } as unknown as RequestQueue, memory, projects,
      embed: async () => { throw new Error('no embedder'); }, ollamaUrl: 'http://127.0.0.1:1',
    });
    return { extractor, memory, chat, project, acquire, chats };
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: { content: '["User likes tea"]' } }))));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tags the memory with the project only in the scope "project"', async () => {
    const scoped = await setup('project');
    expect(await scoped.extractor.run(scoped.chat.id)).toBe(1);
    expect(scoped.memory.list()[0]?.projectId).toBe(scoped.project.id);
    const global = await setup('global');
    expect(await global.extractor.run(global.chat.id)).toBe(1);
    expect(global.memory.list()[0]?.projectId).toBeUndefined();
  });

  it('saves nothing in the scope "off"', async () => {
    const off = await setup('off');
    expect(await off.extractor.run(off.chat.id)).toBe(0);
    expect(off.memory.list()).toEqual([]);
    expect(off.acquire).not.toHaveBeenCalled();
  });

  it('skips turns where a web, fetch or MCP tool ran, and does not look at them again', async () => {
    for (const tool of ['web_search', 'fetch_url', `${MCP_TOOL_PREFIX}srv_tool`]) {
      const { extractor, memory, chat, acquire, chats } = await setup('global', tool);
      expect(await extractor.run(chat.id)).toBe(0);
      expect(memory.list()).toEqual([]);
      expect(acquire).not.toHaveBeenCalled();
      expect((await chats.get(chat.id)).session?.extractedUpTo).toBe(2);
    }
  });
});
