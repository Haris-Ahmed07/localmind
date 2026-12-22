import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { ChatStore, type Chat } from '../chats.js';
import type { Config } from '../config.js';
import { createHarnessRuntime } from '../harness/runtime.js';
import { PresetStore } from '../presets.js';
import { RequestLog } from '../requestLog.js';
import { TurboManager } from '../turbo/manager.js';
import { ProfileStore } from '../turbo/profiles.js';
import { minimalDocx, minimalPdf } from './testkit.js';

const closers: Array<() => Promise<void>> = [];
const VOCAB = ['zorbland', 'quorn', 'banana', 'invoice', 'policy'];
const ANSWER = 'The capital of Zorbland is Quorn [1].';

interface FakeState {
  models: string[];
  embedBodies: Array<Record<string, unknown>>;
  chatBodies: Array<{ model: string; stream?: boolean; think?: unknown; messages: Array<{ role: string; content: string }> }>;
  embedFails: boolean;
  description: string;
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  });
}

/** Word count vector over a small vocabulary. A text without a known word has no direction (score 0). */
const vectorOf = (text: string): number[] => VOCAB.map((word) => text.toLowerCase().split(word).length - 1);

async function startFake(state: FakeState): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = (chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) as Record<string, unknown> & FakeState['chatBodies'][number];
      const json = (value: unknown, status = 200): void => {
        res.statusCode = status;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify(value));
      };
      if (req.url === '/api/tags') return json({ models: state.models.map((name) => ({ name })) });
      if (req.url === '/api/show') return json({ capabilities: body.model === 'embed-x' ? ['embedding'] : ['completion', 'tools'], template: '' });
      if (req.url === '/api/embed') {
        state.embedBodies.push(body);
        if (state.embedFails) return json({ error: 'model not found' }, 404);
        return json({ embeddings: (body.input as unknown as string[]).map(vectorOf) });
      }
      state.chatBodies.push(body);
      const stats = { done: true, prompt_eval_count: 50, eval_count: 5, prompt_eval_duration: 1e6, eval_duration: 1e9 };
      if (body.stream === false) return json({ message: { role: 'assistant', content: state.description }, ...stats });
      res.setHeader('content-type', 'application/x-ndjson');
      res.end(`${JSON.stringify({ message: { role: 'assistant', content: ANSWER }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: '' }, ...stats })}\n`);
    });
  });
  return `http://127.0.0.1:${await listen(server)}`;
}

async function start(overrides: Partial<FakeState> = {}) {
  const state: FakeState = { models: ['chat-x'], embedBodies: [], chatBodies: [], embedFails: false, description: 'desc', ...overrides };
  const ollamaUrl = await startFake(state);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-kb-'));
  const config: Config = {
    host: '127.0.0.1', port: 3000, ollamaUrl, apiKey: 'k', corsOrigins: '*', dataDir,
    turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: dataDir },
    search: { provider: 'auto', searxngUrl: null, braveApiKey: null },
  };
  const presets = new PresetStore(path.join(dataDir, 'presets.json'));
  const chats = new ChatStore(path.join(dataDir, 'chats'));
  const turboProfiles = new ProfileStore(path.join(dataDir, 'turbo.json'));
  const harness = createHarnessRuntime(config, chats, presets, turboProfiles);
  const app = createApp({ config, presets, log: new RequestLog(), chats, turbo: new TurboManager(config.turbo, turboProfiles, ollamaUrl), turboProfiles, harness, webDist: path.join(dataDir, 'none') });
  const url = `http://127.0.0.1:${await listen(createServer(app))}`;
  const call = (route: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<Response> =>
    fetch(`${url}${route}`, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer k' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const raw = (route: string, bytes: Buffer): Promise<Response> =>
    fetch(`${url}${route}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', authorization: 'Bearer k' }, body: new Uint8Array(bytes) });
  const session = async (): Promise<string> => ((await (await call('/agent/sessions', { model: 'chat-x' })).json()) as { id: string }).id;
  const useEmbedding = async (): Promise<void> => void (await harness.store.update({ agent: { embeddingModel: 'embed-x' } }));
  return { state, call, raw, session, useEmbedding, harness, dataDir, url };
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const ndjson = async (res: Response): Promise<Array<Record<string, unknown>>> =>
  (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
const FACT = Buffer.from('The capital of Zorbland is Quorn. Zorbland has no other city.');

describe('files in the knowledge base', () => {
  it('keeps the original, downloads it with the right headers and deletes it with the document', async () => {
    const { call, raw, useEmbedding, dataDir } = await start();
    await useEmbedding();
    await call('/admin/knowledge', { name: 'docs' });
    const pdf = minimalPdf('Zorbland facts');
    const doc = (await (await raw('/admin/knowledge/docs/documents?filename=r%C3%A9sum%C3%A9%20Zorbland.pdf', pdf)).json()) as { id: string; name: string; hasFile: boolean; embedded: boolean };
    expect(doc).toMatchObject({ name: 'résumé Zorbland.pdf', hasFile: true, embedded: true });
    const stored = path.join(dataDir, 'knowledge', 'files', 'docs', `${doc.id}.pdf`);
    expect(readFileSync(stored).equals(pdf)).toBe(true);

    const download = await call(`/admin/knowledge/docs/docs/${doc.id}/file`);
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/pdf');
    expect(download.headers.get('content-disposition')).toBe(`inline; filename="r_sum_ Zorbland.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9%20Zorbland.pdf`);
    expect(Buffer.from(await download.arrayBuffer()).equals(pdf)).toBe(true);

    const html = (await (await raw('/admin/knowledge/docs/documents?filename=page.html', Buffer.from('<p>Zorbland</p>'))).json()) as { id: string };
    const page = await call(`/admin/knowledge/docs/docs/${html.id}/file`);
    expect(page.headers.get('content-disposition')).toMatch(/^attachment;/);
    expect(page.headers.get('content-security-policy')).toContain('sandbox');

    expect((await call(`/admin/knowledge/docs/docs/${doc.id}/file`, undefined, 'GET')).status).toBe(200);
    await call(`/admin/knowledge/docs/documents/${doc.id}`, undefined, 'DELETE');
    expect(existsSync(stored)).toBe(false);
    expect((await call(`/admin/knowledge/docs/docs/${doc.id}/file`)).status).toBe(404);
    expect(readdirSync(path.join(dataDir, 'knowledge', 'files', 'docs'))).toHaveLength(2);
    await call('/admin/knowledge/docs', undefined, 'DELETE');
    expect(existsSync(path.join(dataDir, 'knowledge', 'files', 'docs'))).toBe(false);
  });

  it('reads a .docx upload and does not accept a traversal name for a collection', async () => {
    const { call, raw, useEmbedding } = await start();
    await useEmbedding();
    await call('/admin/knowledge', { name: 'docs' });
    const res = await raw('/admin/knowledge/docs/documents?filename=plan.docx', minimalDocx(['Zorbland capital is Quorn']));
    expect(res.status).toBe(201);
    expect((await call('/admin/knowledge/..%2Fx/docs/00000000-0000-0000-0000-000000000000/file')).status).toBe(400);
    const hits = (await (await call('/admin/knowledge/search', { query: 'Quorn' })).json()) as Array<{ document: string }>;
    expect(hits[0]?.document).toBe('plan.docx');
  });

  it('embeds on the CPU and keeps the model loaded', async () => {
    const { call, raw, useEmbedding, state, harness } = await start();
    await useEmbedding();
    await call('/admin/knowledge', { name: 'docs' });
    await raw('/admin/knowledge/docs/documents?filename=a.txt', FACT);
    expect(state.embedBodies[0]).toMatchObject({ model: 'embed-x', keep_alive: '30m', options: { num_gpu: 0 } });
    await harness.store.update({ agent: { embedOnCpu: false } });
    await raw('/admin/knowledge/docs/documents?filename=b.txt', FACT);
    expect(state.embedBodies.at(-1)).not.toHaveProperty('options');
  });
});

describe('chat uploads', () => {
  it('saves the file in chat-uploads, embeds it, links it to the session and writes a memory note', async () => {
    const { raw, session, useEmbedding, harness, dataDir, call } = await start();
    await useEmbedding();
    const id = await session();
    const res = await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT);
    expect(res.status).toBe(201);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ name: 'facts.txt', chars: FACT.length, chunks: 1, embedded: true });
    expect(body.preview).toBe(FACT.toString());
    const docId = body.docId as string;
    expect(readFileSync(path.join(dataDir, 'knowledge', 'files', 'chat-uploads', `${docId}.txt`)).equals(FACT)).toBe(true);
    const docs = (await (await call('/admin/knowledge/chat-uploads/documents')).json()) as Array<{ metadata: { sessionId: string; uploadedAt: string } }>;
    expect(docs[0]?.metadata.sessionId).toBe(id);
    const chat = (await (await call(`/agent/sessions/${id}`)).json()) as Chat;
    expect(chat.session?.attachedDocs).toMatchObject([{ docId, name: 'facts.txt', collection: 'chat-uploads' }]);
    await vi.waitFor(() => expect(harness.memory.list()).toHaveLength(1));
    const note = harness.memory.list()[0]?.text ?? '';
    // No fast model is set, so the description is the first 120 characters.
    expect(note).toBe(`User uploaded facts.txt (${FACT.toString().slice(0, 120)}) on ${new Date().toISOString().slice(0, 10)}; it is in the knowledge base.`);
  });

  it('asks the fast model for the description and strips its reasoning', async () => {
    const { raw, session, harness, state } = await start({ description: '<think>let me see</think>A note about Zorbland' });
    await harness.store.update({ router: { fast: 'fast-x' } });
    const id = await session();
    await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT);
    await vi.waitFor(() => expect(harness.memory.list()).toHaveLength(1));
    expect(harness.memory.list()[0]?.text).toContain('(A note about Zorbland)');
    expect(state.chatBodies[0]).toMatchObject({ model: 'fast-x', think: false });
  });

  it('writes no memory note when the setting is off, and rejects bad requests', async () => {
    const { raw, session, harness, call } = await start();
    await harness.store.update({ knowledge: { memoryNoteOnUpload: false } });
    const id = await session();
    expect((await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT)).status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(harness.memory.list()).toHaveLength(0);
    expect((await raw(`/agent/sessions/${id}/files`, FACT)).status).toBe(400);
    expect((await raw(`/agent/sessions/${id}/files?filename=x.exe`, FACT)).status).toBe(400);
    expect((await raw(`/agent/sessions/${id}/files?filename=scan.pdf`, minimalPdf(''))).status).toBe(422);
    expect((await raw('/agent/sessions/00000000-0000-4000-8000-000000000000/files?filename=a.txt', FACT)).status).toBe(404);
    expect((await call('/agent/sessions/not-an-id/files?filename=a.txt', {})).status).toBe(400);
  });

  it('keeps the file as not embedded without a model, and a model that appears embeds it later', async () => {
    const { raw, session, call, harness } = await start();
    const id = await session();
    const body = (await (await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT)).json()) as { docId: string; embedded: boolean };
    expect(body.embedded).toBe(false);
    const listed = (await (await call('/admin/knowledge/chat-uploads/documents')).json()) as Array<{ embedded: boolean }>;
    expect(listed[0]?.embedded).toBe(false);

    expect((await call('/admin/knowledge/reindex-all', {})).status).toBe(400);
    await call('/admin/harness', { agent: { embeddingModel: 'embed-x' } }, 'PUT');
    await harness.reindex.idle();
    const jobs = (await (await call('/admin/knowledge/jobs')).json()) as { jobs: Array<{ status: string; scope: string; done: number; total: number }>; unembedded: number };
    expect(jobs.jobs[0]).toMatchObject({ status: 'done', scope: 'unembedded', done: 1, total: 1 });
    expect(jobs.unembedded).toBe(0);
    const hits = (await (await call('/admin/knowledge/search', { query: 'Zorbland' })).json()) as unknown[];
    expect(hits).toHaveLength(1);
  });

  it('selects an installed embedding model by itself', async () => {
    const { raw, session, harness } = await start({ models: ['chat-x', 'nomic-embed-text:latest'] });
    const id = await session();
    const body = (await (await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT)).json()) as { embedded: boolean };
    expect(harness.store.get().agent.embeddingModel).toBe('nomic-embed-text:latest');
    expect(body.embedded).toBe(true);
  });
});

describe('re-embed jobs', () => {
  it('re-embeds one document or everything, with progress', async () => {
    const { raw, call, useEmbedding, harness, state } = await start();
    await useEmbedding();
    await call('/admin/knowledge', { name: 'docs' });
    const doc = (await (await raw('/admin/knowledge/docs/documents?filename=a.txt', FACT)).json()) as { id: string };
    await raw('/admin/knowledge/docs/documents?filename=b.txt', Buffer.from('Banana invoice'));
    const before = state.embedBodies.length;
    expect((await (await call(`/admin/knowledge/docs/docs/${doc.id}/reindex`, {})).json())).toMatchObject({ id: doc.id, embedded: true });
    expect(state.embedBodies.length).toBe(before + 1);
    const started = await call('/admin/knowledge/reindex-all', {});
    expect(started.status).toBe(202);
    await harness.reindex.idle();
    const { jobs } = (await (await call('/admin/knowledge/jobs')).json()) as { jobs: Array<{ status: string; total: number; done: number; failed: number }> };
    expect(jobs[0]).toMatchObject({ status: 'done', total: 2, done: 2, failed: 0 });
  });

  it('records failures per document and does not run two jobs at once', async () => {
    const { raw, call, useEmbedding, harness, state } = await start();
    await useEmbedding();
    await call('/admin/knowledge', { name: 'docs' });
    await raw('/admin/knowledge/docs/documents?filename=a.txt', FACT);
    state.embedFails = true;
    expect((await call('/admin/knowledge/reindex-all', {})).status).toBe(202);
    expect((await call('/admin/knowledge/reindex-all', {})).status).toBe(409);
    await harness.reindex.idle();
    const { jobs } = (await (await call('/admin/knowledge/jobs')).json()) as { jobs: Array<{ status: string; failed: number; errors: Array<{ name: string; message: string }> }> };
    expect(jobs[0]).toMatchObject({ status: 'failed', failed: 1 });
    expect(jobs[0]?.errors[0]).toMatchObject({ name: 'a.txt', message: expect.stringContaining('model not found') });
  });
});

const askAgent = (call: Awaited<ReturnType<typeof start>>['call'], sessionId: string, content: string, agent: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<Response> =>
  call('/agent/api/chat', { model: 'chat-x', session_id: sessionId, agent: { tools: [], ...agent }, messages: [{ role: 'user', content }], ...extra });

describe('auto knowledge in chat', () => {
  async function withFile() {
    const kit = await start();
    await kit.useEmbedding();
    const id = await kit.session();
    await kit.raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT);
    return { ...kit, id };
  }

  it('puts the passage in the latest user turn only, and reports the sources', async () => {
    const { call, id, state } = await withFile();
    // Turn 1 is a first message. The file was uploaded before it, so the whole text goes in.
    const first = await ndjson(await askAgent(call, id, 'What is the capital of Zorbland?', { autoKnowledge: true }));
    const sourcesEvent = first.find((l) => l.event === 'sources') as { sources: Array<Record<string, unknown>> };
    expect(sourcesEvent.sources).toMatchObject([{ n: 1, collection: 'chat-uploads', name: 'facts.txt', chunk: null, score: 1 }]);
    expect(first.indexOf(sourcesEvent)).toBeLessThan(first.findIndex((l) => l.done === true));
    const wire = state.chatBodies.at(-1)?.messages ?? [];
    expect(wire.at(-1)?.content).toContain('# Relevant knowledge');
    expect(wire.at(-1)?.content).toContain('[1] facts.txt (full text)');
    expect(wire.at(-1)?.content).toContain('Cite the source number');
    expect(wire.at(-1)?.content.endsWith('What is the capital of Zorbland?')).toBe(true);
    expect(wire.slice(0, -1).some((m) => m.content.includes('Relevant knowledge'))).toBe(false);

    // The history keeps the raw question and the sources of the answer.
    const chat = (await (await call(`/agent/sessions/${id}`)).json()) as Chat;
    expect(chat.messages[0]?.content).toBe('What is the capital of Zorbland?');
    expect(chat.messages[1]?.sources).toMatchObject([{ n: 1, name: 'facts.txt' }]);

    // Turn 2: the older turns carry no block, and the system prefix does not change.
    await ndjson(await askAgent(call, id, 'And the second city of Zorbland?', { autoKnowledge: true }));
    const second = state.chatBodies.at(-1)?.messages ?? [];
    expect(second.slice(0, -1).some((m) => m.content.includes('Relevant knowledge'))).toBe(false);
    expect(second[0]?.content).toBe('What is the capital of Zorbland?');
    expect(second.at(-1)?.content).toContain('[1] facts.txt (chunk 1)');
  });

  it('sends nothing extra unless the request asks for it', async () => {
    const { call, id, state } = await withFile();
    await ndjson(await askAgent(call, id, 'What is the capital of Zorbland?', {}));
    expect(JSON.stringify(state.chatBodies.at(-1))).not.toContain('Relevant knowledge');
    const out = await call('/agent/api/chat', { model: 'chat-x', stream: false, session_id: id, agent: { tools: [] }, messages: [{ role: 'user', content: 'Zorbland?' }] });
    expect(await out.json()).not.toHaveProperty('sources');
  });

  it('skips passages below the score and works when the question matches nothing', async () => {
    const { call, id, state } = await withFile();
    await ndjson(await askAgent(call, id, 'one', { autoKnowledge: true }));
    await ndjson(await askAgent(call, id, 'Tell me about bananas', { autoKnowledge: true }));
    const wire = state.chatBodies.at(-1)?.messages ?? [];
    expect(wire.at(-1)?.content).toBe('Tell me about bananas');
  });

  it('answers in JSON with a sources field, and in OpenAI format with the x-sources header only', async () => {
    const { call, id } = await withFile();
    const json = (await (await askAgent(call, id, 'Zorbland capital?', { autoKnowledge: true }, { stream: false })).json()) as { sources: unknown[]; message: unknown };
    expect(json.sources).toHaveLength(1);
    const openAi = await call('/agent/v1/chat/completions', { model: 'chat-x', session_id: id, agent: { tools: [], autoKnowledge: true }, messages: [{ role: 'user', content: 'Zorbland capital again?' }] });
    const header = JSON.parse(openAi.headers.get('x-sources') ?? '[]') as Array<{ name: string }>;
    expect(header[0]?.name).toBe('facts.txt');
    expect(await openAi.json()).not.toHaveProperty('sources');
  });

  it('works without a session: stateless request over the chosen collections', async () => {
    const { call, state } = await withFile();
    const out = await ndjson(await call('/agent/api/chat', {
      model: 'chat-x', agent: { tools: [], autoKnowledge: true, collections: ['chat-uploads'] }, messages: [{ role: 'user', content: 'Zorbland capital?' }],
    }));
    expect(out.find((l) => l.event === 'sources')).toBeDefined();
    expect(state.chatBodies.at(-1)?.messages.at(-1)?.content).toContain('[1] facts.txt (chunk 1)');
  });
});

describe('pure model API', () => {
  it('never adds knowledge or memory to /api and /v1, even when auto knowledge is on', async () => {
    const { call, raw, session, useEmbedding, harness, state } = await start();
    await useEmbedding();
    await harness.store.update({ knowledge: { autoKnowledge: true } });
    const id = await session();
    await raw(`/agent/sessions/${id}/files?filename=facts.txt`, FACT);
    await vi.waitFor(() => expect(harness.memory.list()).toHaveLength(1));
    const messages = [{ role: 'user', content: 'What is the capital of Zorbland?' }];
    state.chatBodies.length = 0;
    await (await call('/api/chat', { model: 'chat-x', stream: false, messages, agent: { autoKnowledge: true, memory: true }, session_id: id })).text();
    await (await call('/v1/chat/completions', { model: 'chat-x', messages, agent: { autoKnowledge: true, memory: true } })).text();
    expect(state.chatBodies).toHaveLength(2);
    for (const body of state.chatBodies) {
      expect(body.messages).toEqual(messages);
      expect(JSON.stringify(body)).not.toMatch(/Relevant knowledge|uploaded facts\.txt|Memories/);
    }
  });
});
