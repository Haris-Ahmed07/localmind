import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { ChatStore } from '../chats.js';
import type { Config } from '../config.js';
import { PresetStore } from '../presets.js';
import { RequestLog } from '../requestLog.js';
import { TurboManager } from '../turbo/manager.js';
import { ProfileStore } from '../turbo/profiles.js';
import { createHarnessRuntime } from './runtime.js';

const closers: Array<() => Promise<void>> = [];
const ALWAYS_TEMPLATE = readFileSync(new URL('./fixtures/qwen3-4b.template.txt', import.meta.url), 'utf8');
const OPTIONAL_TEMPLATE = '{{ if not .Think }}<think>\n\n</think>{{ end }}';
const TEMPLATES: Record<string, string> = { always: ALWAYS_TEMPLATE, optional: OPTIONAL_TEMPLATE };
const CAPABILITIES: Record<string, string[] | 'fail'> = {
  always: ['completion', 'thinking', 'tools'],
  optional: ['completion', 'thinking', 'tools'],
  plain: ['completion'],
  thinker: ['completion', 'thinking', 'tools'],
  broken: 'fail',
};

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  });
}

interface Fake {
  url: string;
  received: Array<{ path: string; body: Record<string, unknown> }>;
}

async function startFakeOllama(): Promise<Fake> {
  const received: Fake['received'] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>) : {};
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/tags') return void res.end(JSON.stringify({ models: [] }));
      if (req.url === '/v1/models') return void res.end(JSON.stringify({ object: 'list', data: [] }));
      if (req.url === '/api/show') {
        const caps = CAPABILITIES[String(body.model)];
        if (caps === 'fail' || caps === undefined) return void res.writeHead(500).end('{}');
        return void res.end(JSON.stringify({ capabilities: caps, template: TEMPLATES[String(body.model)] ?? '' }));
      }
      received.push({ path: req.url ?? '', body });
      if (req.url === '/v1/chat/completions' && body.model === 'always') {
        return void res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'hi', reasoning: 'a "reasoning": quirk' } }] }));
      }
      const delay = body.model === 'slow' ? 250 : 0;
      if (body.model === 'failing') return void res.end(JSON.stringify({ error: 'model failed' }));
      setTimeout(() => res.end(JSON.stringify({ done: true, received: body, eval_count: 2 })), delay);
    });
  });
  return { url: `http://127.0.0.1:${await listen(server)}`, received };
}

async function start() {
  const fake = await startFakeOllama();
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-harness-'));
  const config: Config = {
    host: '127.0.0.1', port: 3000, ollamaUrl: fake.url, apiKey: null, corsOrigins: '*', dataDir,
    turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: dataDir },
    search: { provider: 'auto', searxngUrl: null, braveApiKey: null },
  };
  const presets = new PresetStore(path.join(dataDir, 'presets.json'));
  const chats = new ChatStore(path.join(dataDir, 'chats'));
  const turboProfiles = new ProfileStore(path.join(dataDir, 'turbo.json'));
  const turbo = new TurboManager(config.turbo, turboProfiles, fake.url);
  const harness = createHarnessRuntime(config, chats, presets, turboProfiles);
  const log = new RequestLog();
  const app = createApp({ config, presets, log, chats, turbo, turboProfiles, harness, webDist: path.join(dataDir, 'none') });
  const port = await listen(createServer(app));
  return { url: `http://127.0.0.1:${port}`, fake, harness, presets, log };
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const post = (url: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('think gating', () => {
  it('removes think for a model without thinking and tells the client', async () => {
    const { url, fake, log } = await start();
    const res = await post(`${url}/api/chat`, { model: 'plain', think: true, messages: [] });
    expect(res.headers.get('x-think-notice')).toBe('model has no thinking capability; think ignored');
    expect(fake.received[0]?.body).not.toHaveProperty('think');
    expect(log.latest(1)[0]?.thinkIgnored).toBe(true);
  });

  it('removes think:false silently and keeps think for a thinking model', async () => {
    const { url, fake } = await start();
    const quiet = await post(`${url}/api/generate`, { model: 'plain', think: false, prompt: 'x' });
    expect(quiet.headers.get('x-think-notice')).toBeNull();
    expect(fake.received[0]?.body).not.toHaveProperty('think');
    await post(`${url}/api/generate`, { model: 'thinker', think: true, prompt: 'x' });
    expect(fake.received[1]?.body.think).toBe(true);
  });

  it('gates think and reasoning_effort on /v1', async () => {
    const { url, fake } = await start();
    const res = await post(`${url}/v1/chat/completions`, { model: 'plain', reasoning_effort: 'high', messages: [] });
    expect(res.headers.get('x-think-notice')).not.toBeNull();
    expect(fake.received[0]?.body).not.toHaveProperty('reasoning_effort');
    await post(`${url}/v1/chat/completions`, { model: 'thinker', reasoning_effort: 'high', messages: [] });
    expect(fake.received[1]?.body.reasoning_effort).toBe('high');
  });

  it('does not add think from a preset to a model without thinking', async () => {
    const { url, fake, presets } = await start();
    await presets.set('*', { think: true });
    await post(`${url}/api/chat`, { model: 'plain', messages: [] });
    await post(`${url}/api/chat`, { model: 'thinker', messages: [] });
    expect(fake.received[0]?.body).not.toHaveProperty('think');
    expect(fake.received[1]?.body.think).toBe(true);
  });

  it('forwards the request unchanged when /api/show fails (fail open)', async () => {
    const { url, fake } = await start();
    const res = await post(`${url}/api/chat`, { model: 'broken', think: true, messages: [] });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-think-notice')).toBeNull();
    expect(fake.received[0]?.body.think).toBe(true);
  });
});

describe('think gate for a model that always thinks', () => {
  it('sends think:true for think:false and for no think, with a notice', async () => {
    const { url, fake } = await start();
    const off = await post(`${url}/api/chat`, { model: 'always', think: false, messages: [] });
    expect(off.headers.get('x-think-notice')).toBe('model always thinks; reasoning returned separately');
    expect(fake.received[0]?.body.think).toBe(true);
    await post(`${url}/api/generate`, { model: 'always', prompt: 'x' });
    expect(fake.received[1]?.body.think).toBe(true);
  });

  it('keeps think:true when a preset says false', async () => {
    const { url, fake, presets } = await start();
    await presets.set('*', { think: false });
    await post(`${url}/api/chat`, { model: 'always', messages: [] });
    expect(fake.received[0]?.body.think).toBe(true);
  });

  it('does not touch a model with an off path', async () => {
    const { url, fake } = await start();
    const res = await post(`${url}/api/chat`, { model: 'optional', think: false, messages: [] });
    expect(res.headers.get('x-think-notice')).toBeNull();
    expect(fake.received[0]?.body.think).toBe(false);
  });

  it('asks /v1 for reasoning and returns it as reasoning_content', async () => {
    const { url, fake } = await start();
    const res = await post(`${url}/v1/chat/completions`, { model: 'always', messages: [] });
    expect(fake.received[0]?.body.reasoning_effort).toBe('medium');
    const text = await res.text();
    expect(text).toContain('"reasoning_content":"a \\"reasoning\\": quirk"');
    expect(text).not.toContain('"reasoning":');
  });
});

describe('response cache', () => {
  it('serves a deterministic repeat from the cache, and not a random one', async () => {
    const { url, fake, harness } = await start();
    await harness.store.update({ cache: { enabled: true } });
    const body = { model: 'plain', messages: [], options: { temperature: 0 } };
    expect((await post(`${url}/api/chat`, body)).headers.get('x-cache')).toBe('MISS');
    const hit = await post(`${url}/api/chat`, body);
    expect(hit.headers.get('x-cache')).toBe('HIT');
    expect(((await hit.json()) as { done: boolean }).done).toBe(true);
    expect(fake.received).toHaveLength(1);
    const random = await post(`${url}/api/chat`, { model: 'plain', messages: [], options: { temperature: 0.7 } });
    expect(random.headers.get('x-cache')).toBeNull();
  });

  it('does not store an error body', async () => {
    const { url, fake, harness } = await start();
    await harness.store.update({ cache: { enabled: true } });
    const body = { model: 'failing', messages: [], options: { temperature: 0 } };
    await post(`${url}/api/chat`, body);
    expect((await post(`${url}/api/chat`, body)).headers.get('x-cache')).toBe('MISS');
    expect(fake.received).toHaveLength(2);
  });

  it('replays the think notice on a hit', async () => {
    const { url, harness } = await start();
    await harness.store.update({ cache: { enabled: true } });
    const body = { model: 'plain', messages: [], think: true, options: { temperature: 0 } };
    const miss = await post(`${url}/api/chat`, body);
    const notice = miss.headers.get('x-think-notice');
    expect(notice).not.toBeNull();
    const hit = await post(`${url}/api/chat`, body);
    expect(hit.headers.get('x-cache')).toBe('HIT');
    expect(hit.headers.get('x-think-notice')).toBe(notice);
  });

  it('is off by default and can be cleared', async () => {
    const { url, harness } = await start();
    const body = { model: 'plain', messages: [], options: { temperature: 0 } };
    expect((await post(`${url}/api/chat`, body)).headers.get('x-cache')).toBeNull();
    await harness.store.update({ cache: { enabled: true } });
    await post(`${url}/api/chat`, body);
    expect(((await (await fetch(`${url}/admin/cache`, { method: 'DELETE' })).json()) as { cleared: number }).cleared).toBe(1);
  });
});

describe('router/auto', () => {
  it('picks a model by the rules and shows router/auto in the lists', async () => {
    const { url, fake, harness } = await start();
    await harness.store.update({ router: { fast: 'plain', coder: 'thinker' } });
    const fastRes = await post(`${url}/api/chat`, { model: 'router/auto', messages: [{ role: 'user', content: 'hi there' }] });
    expect(fastRes.headers.get('x-routed-model')).toBe('plain');
    const codeRes = await post(`${url}/v1/chat/completions`, { model: 'router/auto', messages: [{ role: 'user', content: 'fix this bug' }] });
    expect(codeRes.headers.get('x-routed-model')).toBe('thinker');
    expect(fake.received.map((r) => r.body.model)).toEqual(['plain', 'thinker']);
    const tags = (await (await fetch(`${url}/api/tags`)).json()) as { models: Array<{ name: string }> };
    expect(tags.models.map((m) => m.name)).toContain('router/auto');
    const models = (await (await fetch(`${url}/v1/models`)).json()) as { data: Array<{ id: string }> };
    expect(models.data.map((m) => m.id)).toContain('router/auto');
  });

  it('answers 400 and is not listed when no tier is set', async () => {
    const { url } = await start();
    expect((await post(`${url}/api/chat`, { model: 'router/auto', messages: [] })).status).toBe(400);
    const tags = (await (await fetch(`${url}/api/tags`)).json()) as { models: Array<{ name: string }> };
    expect(tags.models.map((m) => m.name)).not.toContain('router/auto');
    const models = (await (await fetch(`${url}/v1/models`)).json()) as { data: Array<{ id: string }> };
    expect(models.data.map((m) => m.id)).not.toContain('router/auto');
  });
});

describe('request queue', () => {
  it('answers 503 with Retry-After when the queue is full, and logs the wait', async () => {
    const { url, harness, log } = await start();
    await harness.store.update({ queue: { maxQueue: 1 } });
    const send = (): Promise<Response> => post(`${url}/api/chat`, { model: 'slow', messages: [] });
    const first = send();
    await new Promise((r) => setTimeout(r, 50));
    const second = send();
    await new Promise((r) => setTimeout(r, 50));
    const third = await send();
    expect(third.status).toBe(503);
    expect(third.headers.get('retry-after')).not.toBeNull();
    expect((await first).status).toBe(200);
    expect((await second).status).toBe(200);
    const waits = log.latest(10).filter((e) => e.status === 200).map((e) => e.queueWaitMs ?? 0);
    expect(Math.max(...waits)).toBeGreaterThan(100);
  });

  it('caps background work with maxPredictDefault only when the client sets no limit', async () => {
    const { url, fake } = await start();
    await post(`${url}/api/chat`, { model: 'plain', messages: [] }, { 'x-priority': 'background' });
    await post(`${url}/api/chat`, { model: 'plain', messages: [], options: { num_predict: 10 } }, { 'x-priority': 'background' });
    await post(`${url}/api/chat`, { model: 'plain', messages: [] });
    expect((fake.received[0]?.body.options as Record<string, unknown>).num_predict).toBe(4096);
    expect((fake.received[1]?.body.options as Record<string, unknown>).num_predict).toBe(10);
    expect(fake.received[2]?.body.options).toBeUndefined();
  });

  it('shows running requests without prompt content', async () => {
    const { url } = await start();
    const running = post(`${url}/api/chat`, { model: 'slow', messages: [{ role: 'user', content: 'secret prompt' }] });
    await new Promise((r) => setTimeout(r, 60));
    const text = await (await fetch(`${url}/admin/queue`)).text();
    expect(text).toContain('"running":[{');
    expect(text).not.toContain('secret');
    await running;
  });
});

describe('HarnessStore', () => {
  it('applies two updates at the same time on top of each other', async () => {
    const { harness } = await start();
    await Promise.all([harness.store.update({ queue: { maxQueue: 7 } }), harness.store.update({ cache: { enabled: true } })]);
    expect(harness.store.get().queue.maxQueue).toBe(7);
    expect(harness.store.get().cache.enabled).toBe(true);
  });

  it('keeps working after an invalid update', async () => {
    const { harness } = await start();
    await expect(harness.store.update({ queue: { maxQueue: -1 } })).rejects.toThrow();
    await expect(harness.store.update({ queue: { maxQueue: 9 } })).resolves.toBeDefined();
  });
});
