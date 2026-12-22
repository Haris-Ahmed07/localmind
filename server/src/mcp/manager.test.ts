import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolRegistry } from '../agent/tools/registry.js';
import { McpStore, validateMcpConfig } from './config.js';
import { McpManager, MAX_ATTEMPTS } from './manager.js';
import { ECHO_TOOL, fakeSession, scriptedConnector } from './testkit.js';
import type { McpConnector } from './types.js';

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
};

function setup(servers: Record<string, unknown>, connector: McpConnector) {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'mcp-')), 'mcp.json');
  const store = new McpStore(file);
  const manager = new McpManager(store, connector, 100);
  return { store, manager, load: () => manager.update(() => validateMcpConfig({ mcpServers: servers })) };
}

const stdio = { command: 'x' };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('McpManager', () => {
  it('connects enabled servers, lists tools and names them mcp__server__tool', async () => {
    const { manager, load } = setup({ 'My Server': stdio, off: { ...stdio, enabled: false } }, scriptedConnector([fakeSession()]));
    await load();
    await settle();
    const [mine, off] = manager.status();
    expect(mine).toMatchObject({ state: 'connected', tools: [{ name: 'echo', exposedName: 'mcp__My_Server__echo', enabled: true }] });
    expect(off).toMatchObject({ state: 'disabled', tools: [] });
  });

  it('resolves only requested, connected and enabled tools, and calls through the session', async () => {
    const session = fakeSession([ECHO_TOOL, { ...ECHO_TOOL, name: 'other' }]);
    const { manager, load } = setup({ s: { ...stdio, disabledTools: ['other'] } }, scriptedConnector([session]));
    await load();
    await settle();
    expect(manager.resolve(['mcp__s__echo', 'mcp__s__other', 'calculator']).map((t) => t.name)).toEqual(['mcp__s__echo']);
    expect(manager.resolve([])).toEqual([]);
    const tool = manager.resolve(['mcp__s__echo'])[0];
    expect(await tool?.run({ text: 'hi' }, { signal: new AbortController().signal, collections: [], runState: { webContentRead: false } })).toBe('echo hi');
  });

  it('switching a tool off needs no reconnect', async () => {
    const connector = scriptedConnector([fakeSession()]);
    const { manager, load } = setup({ s: stdio }, connector);
    await load();
    await settle();
    await manager.update((c) => ({ servers: c.servers.map((s) => ({ ...s, disabledTools: ['echo'] })) }));
    await settle();
    expect(connector.attempts()).toBe(1);
    expect(manager.resolve(['mcp__s__echo'])).toEqual([]);
    expect(manager.status()[0]?.tools[0]?.enabled).toBe(false);
  });

  it('reconnects with backoff, then gives up after the limit', async () => {
    const connector = scriptedConnector([new Error('spawn fail')]);
    const { manager, load } = setup({ s: stdio }, connector);
    await load();
    await settle();
    expect(manager.status()[0]).toMatchObject({ state: 'error', error: 'spawn fail' });
    expect(connector.attempts()).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(connector.attempts()).toBe(2);
    await vi.advanceTimersByTimeAsync(199);
    expect(connector.attempts()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(connector.attempts()).toBe(3);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(connector.attempts()).toBe(MAX_ATTEMPTS);
    expect(manager.status()[0]?.state).toBe('error');
  });

  it('recovers when a later try works, and reconnects after the connection drops', async () => {
    let drop: (() => void) | undefined;
    const second = fakeSession();
    const results = [new Error('down'), fakeSession(), second];
    let used = 0;
    const connector: McpConnector = async (_c, hooks) => {
      const next = results[used++];
      if (!next || next instanceof Error) throw next ?? new Error('none');
      drop = () => hooks.onClose('process exited');
      return next;
    };
    const { manager, load } = setup({ s: stdio }, connector);
    await load();
    await settle();
    await vi.advanceTimersByTimeAsync(100);
    expect(manager.status()[0]?.state).toBe('connected');
    drop?.();
    expect(manager.status()[0]).toMatchObject({ state: 'error', error: 'process exited' });
    await vi.advanceTimersByTimeAsync(100);
    expect(manager.status()[0]?.state).toBe('connected');
    expect(used).toBe(3);
  });

  it('restart closes the old session and connects a new one', async () => {
    const first = fakeSession();
    const second = fakeSession();
    const { manager, load } = setup({ s: stdio }, scriptedConnector([first, second]));
    await load();
    await settle();
    expect(manager.restart('s')).toBe(true);
    expect(manager.restart('nope')).toBe(false);
    await settle();
    expect(first.closed).toBe(true);
    expect(manager.status()[0]?.state).toBe('connected');
    expect(second.closed).toBe(false);
  });

  it('applies a config change and removes a deleted server', async () => {
    const first = fakeSession();
    const { manager, load } = setup({ a: stdio, b: stdio }, scriptedConnector([first, fakeSession()]));
    await load();
    await settle();
    await manager.update((c) => ({ servers: c.servers.filter((s) => s.name !== 'a') }));
    await settle();
    expect(first.closed).toBe(true);
    expect(manager.status().map((s) => s.name)).toEqual(['b']);
  });

  it('keeps a stderr tail with whole lines, without secrets', async () => {
    const connector: McpConnector = async (_c, hooks) => {
      hooks.onStderr('starting\nauth tok_1234567890abcdef f');
      hooks.onStderr('ailed\n');
      return fakeSession();
    };
    const { manager, load } = setup({ s: { ...stdio, env: { API_TOKEN: 'tok_1234567890abcdef' } } }, connector);
    await load();
    await settle();
    expect(manager.status()[0]?.stderrTail).toEqual(['starting', 'auth ******** failed']);
  });

  it('stop closes every session', async () => {
    const session = fakeSession();
    const { manager, load } = setup({ s: stdio }, scriptedConnector([session]));
    await load();
    await settle();
    await manager.stop();
    expect(session.closed).toBe(true);
  });
});

describe('ToolRegistry with MCP tools', () => {
  it('adds MCP tools only when the request names them', async () => {
    const { manager, load } = setup({ s: stdio }, scriptedConnector([fakeSession()]));
    await load();
    await settle();
    const settings = () => ({ agent: { tools: {}, embeddingModel: '' } }) as never;
    const registry = new ToolRegistry({
      settings, search: {} as never, dockerAvailable: () => false,
      knowledge: {} as never, memory: {} as never, embed: {} as never, mcp: manager,
    });
    expect(registry.resolve().map((t) => t.name)).toEqual([]);
    expect(registry.resolve(['mcp__s__echo']).map((t) => t.name)).toEqual(['mcp__s__echo']);
    expect(registry.resolve([]).map((t) => t.name)).toEqual([]);
  });
});
