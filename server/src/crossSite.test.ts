import express from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createCrossSiteGuard, hostnameOf, parseAllowedHosts } from './crossSite.js';
import { errorHandler } from './errors.js';

const KEY = 'secret-key-123';
const servers: Array<{ close: () => void }> = [];

async function start(apiKey: string | null, extraHosts: string[] = []) {
  const app = express();
  app.use(['/admin', '/agent'], createCrossSiteGuard({ apiKey, extraHosts, localHosts: () => ['localhost', '127.0.0.1', '192.168.1.5', 'mypc'] }));
  app.all('/{*splat}', (_req, res) => void res.json({ ok: true }));
  app.use(errorHandler);
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((resolve) => server.once('listening', resolve));
  const port = (server.address() as AddressInfo).port;
  // node:http lets a test set the Host header. fetch does not.
  const call = (path: string, method: string, headers: Record<string, string> = {}): Promise<number> =>
    new Promise((resolve, reject) => {
      const request = http.request({ host: '127.0.0.1', port, path, method, headers }, (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      });
      request.on('error', reject);
      request.end();
    });
  return { call, port };
}

afterEach(() => {
  servers.splice(0).forEach((server) => server.close());
});

describe('cross-site guard', () => {
  it('lets changes without an Origin and with the same Origin through', async () => {
    const { call, port } = await start(null);
    expect(await call('/admin/mcp', 'PUT')).toBe(200);
    expect(await call('/agent/sessions', 'POST')).toBe(200);
    expect(await call('/admin/mcp', 'PUT', { origin: `http://127.0.0.1:${port}` })).toBe(200);
  });

  it('blocks a request from another website, another port or the null origin', async () => {
    const { call, port } = await start(null);
    expect(await call('/admin/mcp', 'PUT', { origin: 'https://evil.example' })).toBe(403);
    expect(await call('/admin/mcp', 'PUT', { origin: `http://127.0.0.1:${port + 1}` })).toBe(403);
    expect(await call('/admin/mcp', 'PUT', { origin: 'null' })).toBe(403);
    expect(await call('/agent/projects/1', 'DELETE', { origin: 'https://evil.example' })).toBe(403);
  });

  it('does not check reads', async () => {
    const { call } = await start(null);
    expect(await call('/admin/mcp', 'GET', { origin: 'https://evil.example' })).toBe(200);
  });

  it('blocks an unknown Host name (DNS rebinding) and allows names of this PC or ALLOWED_HOSTS', async () => {
    const { call } = await start(null, ['ai.home']);
    expect(await call('/admin/mcp', 'PUT', { host: 'attacker.example:3000' })).toBe(403);
    expect(await call('/admin/mcp', 'PUT', { host: 'localhost:3000' })).toBe(200);
    expect(await call('/admin/mcp', 'PUT', { host: '192.168.1.5:3000' })).toBe(200);
    expect(await call('/admin/mcp', 'PUT', { host: 'MyPC' })).toBe(200);
    expect(await call('/admin/mcp', 'PUT', { host: 'ai.home' })).toBe(200);
  });

  it('skips the checks for a valid API key', async () => {
    const { call } = await start(KEY);
    expect(await call('/admin/mcp', 'PUT', { origin: 'https://evil.example', authorization: `Bearer ${KEY}` })).toBe(200);
    expect(await call('/admin/mcp', 'PUT', { origin: 'https://evil.example', authorization: 'Bearer wrong' })).toBe(403);
  });

  it('does not touch the generation endpoints', async () => {
    const { call } = await start(null);
    expect(await call('/agent/api/chat', 'POST', { origin: 'https://evil.example' })).toBe(200);
    expect(await call('/agent/v1/chat/completions', 'POST', { origin: 'https://evil.example' })).toBe(200);
  });
});

describe('helpers', () => {
  it('reads the host name of a Host header', () => {
    expect(hostnameOf('Localhost:3000')).toBe('localhost');
    expect(hostnameOf('[::1]:3000')).toBe('::1');
    expect(hostnameOf('192.168.1.5')).toBe('192.168.1.5');
  });

  it('parses ALLOWED_HOSTS', () => {
    expect(parseAllowedHosts(' A.home, b.home ,,')).toEqual(['a.home', 'b.home']);
    expect(parseAllowedHosts(undefined)).toEqual([]);
  });
});
