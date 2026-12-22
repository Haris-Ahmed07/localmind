import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { ChatStore } from './chats.js';
import { PresetStore } from './presets.js';
import { TurboManager } from './turbo/manager.js';
import { ProfileStore } from './turbo/profiles.js';
import { RequestLog } from './requestLog.js';

const API_KEY = 'secret-key-123';
const closers: Array<() => Promise<void>> = [];

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  });
}

// A fake Ollama that echoes the JSON body it receives and adds eval stats.
async function startFakeOllama(): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (req.url === '/api/tags') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ models: [{ name: 'fake:1b', size: 1e9, details: { parameter_size: '1B', quantization_level: 'Q4' } }] }));
        return;
      }
      const received = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
      res.setHeader('content-type', 'application/x-ndjson');
      res.write(JSON.stringify({ response: 'a' }) + '\n');
      res.end(JSON.stringify({ done: true, received, eval_count: 5, eval_duration: 1e9, prompt_eval_count: 3 }) + '\n');
    });
  });
  return `http://127.0.0.1:${await listen(server)}`;
}

async function startApp(apiKey: string | null) {
  const ollamaUrl = await startFakeOllama();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-server-'));
  const config: Config = { host: '127.0.0.1', port: 3000, ollamaUrl, apiKey, corsOrigins: '*', dataDir, turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: dataDir }, search: { provider: 'auto', searxngUrl: null, braveApiKey: null } };
  const presets = new PresetStore(path.join(dataDir, 'presets.json'));
  const log = new RequestLog();
  const turboProfiles = new ProfileStore(path.join(dataDir, 'turbo.json'));
  const turbo = new TurboManager(config.turbo, turboProfiles, ollamaUrl);
  const app = createApp({ config, presets, log, chats: new ChatStore(path.join(dataDir, 'chats')), turbo, turboProfiles, webDist: path.join(dataDir, 'none') });
  const server = createServer(app);
  const port = await listen(server);
  return { url: `http://127.0.0.1:${port}`, presets, log };
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

describe('auth', () => {
  it('returns 401 JSON without a key and on a wrong key', async () => {
    const { url } = await startApp(API_KEY);
    for (const path of ['/api/tags', '/v1/models', '/admin/info']) {
      const response = await fetch(url + path);
      expect(response.status).toBe(401);
      expect(await response.json()).toHaveProperty('error');
    }
    const wrong = await fetch(url + '/api/tags', { headers: { authorization: 'Bearer nope' } });
    expect(wrong.status).toBe(401);
  });

  it('accepts Bearer and x-api-key', async () => {
    const { url } = await startApp(API_KEY);
    expect((await fetch(url + '/api/tags', { headers: { authorization: `Bearer ${API_KEY}` } })).status).toBe(200);
    expect((await fetch(url + '/api/tags', { headers: { 'x-api-key': API_KEY } })).status).toBe(200);
  });

  it('never reveals the key in /admin/info', async () => {
    const { url } = await startApp(API_KEY);
    const text = await (await fetch(url + '/admin/info', { headers: { 'x-api-key': API_KEY } })).text();
    expect(text).not.toContain(API_KEY);
    expect(JSON.parse(text)).toMatchObject({ authEnabled: true });
  });
});

describe('proxy', () => {
  it('merges presets, keeps client values and logs stats', async () => {
    const { url, presets, log } = await startApp(null);
    await presets.set('fake:1b', { options: { num_predict: 5, temperature: 0.1 } });
    const response = await fetch(url + '/api/generate', json({ model: 'fake:1b', prompt: 'hi', options: { temperature: 0.9 } }));
    const lines = (await response.text()).trim().split('\n');
    const last = JSON.parse(lines.at(-1) ?? '{}');
    expect(last.received.options).toEqual({ num_predict: 5, temperature: 0.9 });
    const [entry] = log.latest(1);
    expect(entry).toMatchObject({ method: 'POST', path: '/api/generate', model: 'fake:1b', status: 200, evalCount: 5, tokensPerSecond: 5 });
    expect(JSON.stringify(entry)).not.toContain('"hi"');
  });

  it('returns 502 when Ollama is down', async () => {
    const { url } = await startApp(null);
    closers.splice(0, 1)[0]?.(); // close the fake Ollama
    await new Promise((r) => setTimeout(r, 50));
    const response = await fetch(url + '/api/chat', json({ model: 'x' }));
    expect(response.status).toBe(502);
  });
});

describe('guide', () => {
  it('is public and never contains the API key', async () => {
    const { url } = await startApp(API_KEY);
    for (const route of ['/guide.md', '/llms.txt']) {
      const response = await fetch(url + route);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toContain('text/markdown');
      const text = await response.text();
      expect(text).not.toContain(API_KEY);
      expect(text).toContain('<API_KEY>');
      expect(text).toContain('fake:1b');
    }
  });
});

describe('admin presets', () => {
  it('validates input and stores a preset', async () => {
    const { url } = await startApp(null);
    const bad = await fetch(url + '/admin/presets/m', { ...json({ nope: 1 }), method: 'PUT' });
    expect(bad.status).toBe(400);
    const ok = await fetch(url + `/admin/presets/${encodeURIComponent('hf.co/a/b:q4')}`, { ...json({ think: false }), method: 'PUT' });
    expect(ok.status).toBe(200);
    expect(await (await fetch(url + '/admin/presets')).json()).toEqual({ 'hf.co/a/b:q4': { think: false } });
  });
});

describe('admin chats', () => {
  it('creates, lists, exports, renames and deletes a chat', async () => {
    const { url } = await startApp(null);
    const created = await fetch(url + '/admin/chats', json({ title: 'T', model: 'm', messages: [{ role: 'user', content: 'hi there' }] }));
    expect(created.status).toBe(201);
    const chat = (await created.json()) as { id: string };
    const list = (await (await fetch(url + '/admin/chats?q=there')).json()) as { items: unknown[] };
    expect(list.items).toHaveLength(1);
    const md = await fetch(`${url}/admin/chats/${chat.id}/export?format=md`);
    expect(await md.text()).toContain('hi there');
    const renamed = await fetch(`${url}/admin/chats/${chat.id}`, { ...json({ title: 'New' }), method: 'PATCH' });
    expect(((await renamed.json()) as { title: string }).title).toBe('New');
    expect((await fetch(`${url}/admin/chats/bad-id`)).status).toBe(400);
    expect((await fetch(url + '/admin/chats', { method: 'DELETE' })).status).toBe(400);
    expect((await fetch(`${url}/admin/chats/${chat.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(`${url}/admin/chats/${chat.id}`)).status).toBe(404);
  });
});
