import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express, { type Request } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorHandler, HttpError } from '../errors.js';
import { McpStore } from './config.js';
import { McpManager } from './manager.js';
import { createMcpRouter, requireAdmin } from './router.js';
import { fakeSession, scriptedConnector } from './testkit.js';

const SECRET = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
const servers: Array<{ close: () => void }> = [];

async function start() {
  const store = new McpStore(path.join(mkdtempSync(path.join(tmpdir(), 'mcp-')), 'mcp.json'));
  const manager = new McpManager(store, scriptedConnector([fakeSession()]));
  const app = express();
  app.use('/admin', createMcpRouter({ manager, authEnabled: true }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/admin/mcp`;
  const send = async (url: string, method: string, body?: unknown) => {
    const response = await fetch(base + url, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  };
  return { send, manager };
}

afterEach(() => {
  servers.splice(0).forEach((server) => server.close());
});

describe('admin MCP routes', () => {
  it('imports a Claude Desktop file and never returns secrets', async () => {
    const { send } = await start();
    const imported = await send('/import', 'POST', { json: JSON.stringify({ mcpServers: { gh: { command: 'npx', args: ['x'], env: { GITHUB_TOKEN: SECRET } } } }) });
    expect(imported.status).toBe(200);
    expect(imported.body.imported).toEqual(['gh']);
    const read = await send('', 'GET');
    expect(JSON.stringify(read.body)).not.toContain(SECRET);
    expect(read.body.presets).toBeInstanceOf(Array);
  });

  it('keeps the stored secret when a PUT sends the mask back', async () => {
    const { send, manager } = await start();
    await send('/import', 'POST', { mcpServers: { gh: { command: 'npx', env: { GITHUB_TOKEN: SECRET } } } });
    const read = await send('', 'GET');
    await send('', 'PUT', { mcpServers: { gh: { ...(read.body.mcpServers as Record<string, object>).gh, enabled: false } } });
    const stored = manager.config().servers[0];
    expect(stored?.enabled).toBe(false);
    expect(stored?.transport).toMatchObject({ env: { GITHUB_TOKEN: SECRET } });
  });

  it('refuses a hidden value that has no stored secret', async () => {
    const { send } = await start();
    const response = await send('', 'PUT', { mcpServers: { gh: { command: 'npx', env: { GITHUB_TOKEN: '********' } } } });
    expect(response.status).toBe(400);
  });

  it('keeps the secret when a server is renamed, by previousName or by position', async () => {
    const { send, manager } = await start();
    await send('/import', 'POST', { mcpServers: { gh: { command: 'npx', env: { GITHUB_TOKEN: SECRET } } } });
    await send('', 'PUT', { mcpServers: { gh2: { command: 'npx', env: { GITHUB_TOKEN: '********' } } } });
    expect(manager.config().servers[0]).toMatchObject({ name: 'gh2', transport: { env: { GITHUB_TOKEN: SECRET } } });
    await send('', 'PUT', { mcpServers: { gh3: { previousName: 'gh2', command: 'npx', env: { GITHUB_TOKEN: '********' } } } });
    expect(manager.config().servers[0]).toMatchObject({ name: 'gh3', transport: { env: { GITHUB_TOKEN: SECRET } } });
  });

  it('answers 400 for bad input and 404 for an unknown restart', async () => {
    const { send } = await start();
    expect((await send('', 'PUT', { mcpServers: { a: {} } })).status).toBe(400);
    expect((await send('/import', 'POST', { json: '{oops' })).status).toBe(400);
    expect((await send('/nope/restart', 'POST')).status).toBe(404);
  });

  it('reports the status of each server', async () => {
    const { send, manager } = await start();
    await send('/import', 'POST', { mcpServers: { a: { command: 'x' } } });
    await vi.waitFor(() => expect(manager.status()[0]?.state).toBe('connected'));
    const status = await send('/status', 'GET');
    expect(status.body.servers).toMatchObject([{ name: 'a', state: 'connected', tools: [{ exposedName: 'mcp__a__echo' }], stderrTail: [] }]);
  });
});

describe('requireAdmin', () => {
  const run = (authEnabled: boolean, method: string, remote: string, headers: Record<string, string> = {}): unknown => {
    let result: unknown = 'not called';
    requireAdmin(authEnabled)({ method, headers, socket: { remoteAddress: remote } } as unknown as Request, {} as never, (error?: unknown) => {
      result = error ?? 'next';
    });
    return result;
  };

  it('blocks reads and changes from other devices when no API key is set', () => {
    expect(run(false, 'PUT', '192.168.1.20')).toBeInstanceOf(HttpError);
    expect(run(false, 'GET', '192.168.1.20')).toBeInstanceOf(HttpError);
    expect(run(false, 'POST', '::ffff:192.168.1.20')).toBeInstanceOf(HttpError);
  });

  it('refuses a request that a proxy forwarded, even from loopback', () => {
    expect(run(false, 'GET', '127.0.0.1', { 'x-forwarded-for': '203.0.113.9' })).toBeInstanceOf(HttpError);
  });

  it('lets this PC and keyed requests through', () => {
    expect(run(false, 'GET', '127.0.0.1')).toBe('next');
    expect(run(false, 'PUT', '::1')).toBe('next');
    expect(run(true, 'PUT', '192.168.1.20')).toBe('next');
    expect(run(true, 'GET', '192.168.1.20')).toBe('next');
  });
});
