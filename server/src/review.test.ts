import express from 'express';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { ChatNotFoundError, ChatStore } from './chats.js';
import type { Config } from './config.js';
import { createHarnessRuntime } from './harness/runtime.js';
import { PresetStore, PresetValidationError, validateModelName } from './presets.js';
import { RequestLog } from './requestLog.js';
import { createTurboRouter } from './turbo/router.js';
import type { TurboManager } from './turbo/manager.js';
import { ProfileStore } from './turbo/profiles.js';

const closers: Array<() => Promise<void>> = [];

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  });
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

interface Fake {
  url: string;
  seen: Array<{ url: string; body: string }>;
  showCalls: () => number;
}

async function startFake(): Promise<Fake> {
  const seen: Fake['seen'] = [];
  let show = 0;
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const url = req.url ?? '';
      res.setHeader('content-type', 'application/json');
      if (url === '/api/tags') return void res.end(JSON.stringify({ models: [{ name: 'm', size: 1, details: {} }] }));
      if (url === '/api/show') {
        show++;
        return void res.end(JSON.stringify({ capabilities: ['completion'], model_info: {} }));
      }
      if (url === '/api/version') return void res.end(JSON.stringify({ version: '0.0.0' }));
      seen.push({ url, body: Buffer.concat(chunks).toString('utf8') });
      setTimeout(() => res.end(JSON.stringify({ done: true })), url === '/api/chat' ? 250 : 0);
    });
  });
  return { url: `http://127.0.0.1:${await listen(server)}`, seen, showCalls: () => show };
}

async function start(apiKey: string | null = null) {
  const fake = await startFake();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-review-'));
  const config: Config = {
    host: '127.0.0.1', port: 3000, ollamaUrl: fake.url, apiKey, corsOrigins: '*', dataDir,
    turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: dataDir },
    search: { provider: 'auto', searxngUrl: null, braveApiKey: null },
  };
  const presets = new PresetStore(path.join(dataDir, 'presets.json'));
  const chats = new ChatStore(path.join(dataDir, 'chats'));
  const turboProfiles = new ProfileStore(path.join(dataDir, 'turbo.json'));
  const turbo = { enabled: false, stopIfRunning: async () => undefined } as unknown as TurboManager;
  const harness = createHarnessRuntime(config, chats, presets, turboProfiles);
  const app = createApp({ config, presets, log: new RequestLog(), chats, turbo, turboProfiles, harness, webDist: path.join(dataDir, 'none') });
  const url = `http://127.0.0.1:${await listen(createServer(app))}`;
  return { url, fake, presets, harness, headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {} };
}

/** fetch cleans dot segments away. A raw request keeps the path as it is. */
function rawPost(url: string, rawPath: string): Promise<number> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: target.hostname, port: target.port, path: rawPath, method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end('{"model":"m"}');
  });
}

const postJson = (url: string, body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal });

describe('client abort', () => {
  it('drops a request that leaves while it waits in the queue', async () => {
    const { url, fake } = await start();
    const first = postJson(`${url}/api/chat`, { model: 'm', messages: [], marker: 'first' });
    await wait(60);
    const controller = new AbortController();
    const second = postJson(`${url}/api/chat`, { model: 'm', messages: [], marker: 'second' }, {}, controller.signal).catch(() => null);
    await wait(60);
    controller.abort();
    await second;
    await first;
    await wait(400);
    expect(fake.seen.filter((s) => s.url === '/api/chat').map((s) => JSON.parse(s.body).marker)).toEqual(['first']);
    const queue = (await (await fetch(`${url}/admin/queue`)).json()) as { running: unknown[]; waiting: unknown[] };
    expect(queue.running).toHaveLength(0);
    expect(queue.waiting).toHaveLength(0);
  });

  it('does not start the generation when the client leaves during a turbo cold start', async () => {
    const upstream: string[] = [];
    const turboServer = createServer((req, res) => {
      upstream.push(req.url ?? '');
      res.end('{}');
    });
    const turboPort = await listen(turboServer);
    let released = 0;
    const stub = {
      enabled: true,
      baseUrl: `http://127.0.0.1:${turboPort}`,
      begin: () => () => { released++; },
      ensure: () => wait(300),
      stopIfRunning: async () => undefined,
    } as unknown as TurboManager;
    const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-cold-'));
    const router = createTurboRouter({
      turbo: stub, profiles: new ProfileStore(path.join(dataDir, 'turbo.json')), presets: new PresetStore(path.join(dataDir, 'p.json')),
      log: new RequestLog(), ollamaUrl: 'http://127.0.0.1:1', modelsDir: dataDir,
    });
    const app = express();
    app.use(express.json(), router);
    const url = `http://127.0.0.1:${await listen(createServer(app))}`;
    const controller = new AbortController();
    const pending = postJson(`${url}/v1/chat/completions`, { model: 'turbo/a', messages: [] }, {}, controller.signal).catch(() => null);
    await wait(80);
    controller.abort();
    await pending;
    await wait(500);
    expect(upstream).toEqual([]);
    expect(released).toBe(1);
  });
});

describe('body and path handling', () => {
  it('forwards a JSON array body instead of failing', async () => {
    const { url, fake } = await start();
    const res = await postJson(`${url}/api/embed`, []);
    expect(res.status).toBe(200);
    expect(fake.seen.at(-1)).toMatchObject({ url: '/api/embed', body: '[]' });
  });

  it('rejects dot segments and double slashes before any routing', async () => {
    const { url, fake } = await start();
    for (const bad of ['/v1/x/../chat/completions', '/api//chat', '/api/%2e%2e/chat', '/agent/api/./chat', '/admin//logs', '/api/chat/..%2fshow']) {
      expect(await rawPost(url, bad), bad).toBe(400);
    }
    expect(fake.seen).toEqual([]);
  });

  it('does not serve case variants of the protected paths', async () => {
    const { url, headers } = await start('secret');
    expect((await fetch(`${url}/Admin/logs`)).status).toBe(404);
    expect((await fetch(`${url}/API/tags`)).status).toBe(404);
    expect((await fetch(`${url}/admin/logs`)).status).toBe(401);
    expect((await fetch(`${url}/admin/logs`, { headers })).status).toBe(200);
  });
});

describe('public guide', () => {
  it('hides preset system prompts when auth is on, shows them when it is off', async () => {
    const secured = await start('secret');
    await secured.presets.set('m', { system: 'TOPSECRET-PROMPT', options: { temperature: 0.2 } });
    const text = await (await fetch(`${secured.url}/guide.md`)).text();
    expect(text).not.toContain('TOPSECRET-PROMPT');
    expect(text).toContain('"temperature":0.2');
    const open = await start();
    await open.presets.set('m', { system: 'TOPSECRET-PROMPT' });
    expect(await (await fetch(`${open.url}/guide.md`)).text()).toContain('TOPSECRET-PROMPT');
  });

  it('gathers model data once in 30 seconds, but shows preset changes at once', async () => {
    const { url, fake, presets } = await start();
    await fetch(`${url}/guide.md`);
    await presets.set('m', { options: { num_predict: 77 } });
    const second = await (await fetch(`${url}/llms.txt`)).text();
    expect(fake.showCalls()).toBe(1);
    expect(second).toContain('"num_predict":77');
  });
});

describe('name-keyed stores', () => {
  it('rejects names that break a plain object', () => {
    for (const name of ['__proto__', 'constructor', 'prototype']) expect(() => validateModelName(name)).toThrow(PresetValidationError);
    expect(validateModelName('qwen3:4b')).toBe('qwen3:4b');
  });
});

describe('ChatStore per-chat lock', () => {
  const input = { title: 't', model: 'm', settings: {}, messages: [] };

  it('does not bring back a removed chat when a save is in flight', async () => {
    const store = new ChatStore(path.join(mkdtempSync(path.join(tmpdir(), 'ai-chats-')), 'c'));
    const chat = await store.create(input);
    const saving = store.persist({ ...chat, title: 'late' });
    const removing = store.remove(chat.id);
    const after = store.persist({ ...chat, title: 'later' });
    await saving;
    await removing;
    await expect(after).rejects.toBeInstanceOf(ChatNotFoundError);
    expect((await store.list('', 10, 0)).total).toBe(0);
  });

  it('serializes updates so none is lost', async () => {
    const store = new ChatStore(path.join(mkdtempSync(path.join(tmpdir(), 'ai-chats-')), 'c'));
    const chat = await store.create({ ...input, settings: {} });
    await Promise.all([store.rename(chat.id, 'one'), store.update(chat.id, { ...input, title: 'two' }), store.rename(chat.id, 'three')]);
    expect((await store.get(chat.id)).title).toBe('three');
  });
});
