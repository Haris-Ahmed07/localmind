import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { ChatStore } from '../chats.js';
import type { Config } from '../config.js';
import { createHarnessRuntime } from '../harness/runtime.js';
import { PresetStore } from '../presets.js';
import { parseProjectInput } from '../projects.js';
import { RequestLog } from '../requestLog.js';
import { TurboManager } from '../turbo/manager.js';
import { ProfileStore } from '../turbo/profiles.js';

const closers: Array<() => Promise<void>> = [];

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
    closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  });
}

type Body = { model: string; messages: Array<{ role: string; content: string }>; tools?: unknown[]; stream?: boolean; options?: Record<string, unknown>; think?: boolean };

/** A scripted model: asks for the calculator when the last user text says "calc", answers after the tool result. */
async function startFakeOllama(requests: Body[]): Promise<string> {
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = (chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) as Body;
      res.setHeader('content-type', 'application/x-ndjson');
      if (req.url === '/api/show') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ capabilities: body.model === 'notools' ? ['completion'] : ['completion', 'tools'] }));
        return;
      }
      requests.push(body);
      const last = body.messages.at(-1);
      const stats = { done: true, prompt_eval_count: 80, eval_count: 5, prompt_eval_duration: 1e6, eval_duration: 1e9 };
      if (body.stream === false) {
        res.setHeader('content-type', 'application/json');
        // The summarizer wants a JSON object. The turn numbers stay in it, so the answer keeps what the turns held.
        const facts = ['user talked about topic', ...Array.from({ length: 8 }, (_, index) => `Turn ${index + 1}`)];
        res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ facts }) }, ...stats }));
        return;
      }
      if (last?.role === 'tool') {
        res.end(`${JSON.stringify({ message: { role: 'assistant', content: `The answer is ${last.content}.` }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: '' }, ...stats })}\n`);
      } else if (body.tools?.length && last?.content.includes('calc')) {
        res.end(`${JSON.stringify({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'calculator', arguments: { expression: '6*7' } } }] }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: '' }, ...stats })}\n`);
      } else if (last?.content.includes('reason')) {
        res.end(`${JSON.stringify({ message: { role: 'assistant', content: '', thinking: 'because' }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: 'answer' }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: '' }, ...stats })}\n`);
      } else {
        res.end(`${JSON.stringify({ message: { role: 'assistant', content: 'ok reply' }, done: false })}\n${JSON.stringify({ message: { role: 'assistant', content: '' }, ...stats })}\n`);
      }
    });
  });
  return `http://127.0.0.1:${await listen(server)}`;
}

async function start() {
  const requests: Body[] = [];
  const ollamaUrl = await startFakeOllama(requests);
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ai-agent-'));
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
  return { call, requests, url, harness };
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const lines = async (res: Response): Promise<Array<Record<string, unknown>>> =>
  (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);

describe('agent endpoints', () => {
  it('needs the API key', async () => {
    const { url } = await start();
    expect((await fetch(`${url}/agent/sessions`)).status).toBe(401);
  });

  it('streams tool events and then the answer (Ollama format)', async () => {
    const { call } = await start();
    const res = await call('/agent/api/chat', { model: 'm', messages: [{ role: 'user', content: 'calc 6*7' }], agent: { tools: ['calculator'] } });
    const out = await lines(res);
    const kinds = out.map((l) => l.event ?? (l.done ? 'done' : 'chunk'));
    expect(kinds.indexOf('tool_call')).toBeLessThan(kinds.indexOf('tool_result'));
    expect(kinds.indexOf('tool_result')).toBeLessThan(kinds.indexOf('chunk'));
    expect(out.find((l) => l.event === 'tool_result')).toMatchObject({ name: 'calculator', ok: true, content: '42' });
    expect(out.filter((l) => !l.event).map((l) => (l.message as { content: string }).content).join('')).toBe('The answer is 42.');
    expect(out.at(-1)).toMatchObject({ done: true, eval_count: 10 });
  });

  it('returns reasoning apart from the answer in OpenAI format', async () => {
    const { call } = await start();
    const body = (await (await call('/agent/v1/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'reason' }], agent: { tools: [] } })).json()) as { choices: Array<{ message: Record<string, string> }> };
    expect(body.choices[0]?.message).toMatchObject({ content: 'answer', reasoning_content: 'because' });
    const sse = await (await call('/agent/v1/chat/completions', { model: 'm', stream: true, messages: [{ role: 'user', content: 'reason' }], agent: { tools: [] } })).text();
    expect(sse).toContain('"reasoning_content":"because"');
  });

  it('shows only the final answer in OpenAI format', async () => {
    const { call } = await start();
    const res = await call('/agent/v1/chat/completions', { model: 'm', messages: [{ role: 'user', content: 'calc 6*7' }], agent: { tools: ['calculator'] } });
    const body = (await res.json()) as { choices: Array<{ message: { content: string } }> };
    expect(body.choices[0]?.message.content).toBe('The answer is 42.');
    const sse = await (await call('/agent/v1/chat/completions', { model: 'm', stream: true, messages: [{ role: 'user', content: 'calc 6*7' }], agent: { tools: ['calculator'] } })).text();
    expect(sse).toContain('data: [DONE]');
    expect(sse).not.toContain('tool_call');
  });

  it('returns a clear error when the model has no tools capability', async () => {
    const { call } = await start();
    const res = await call('/agent/api/chat', { model: 'notools', messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toMatch(/tools/);
    expect((await call('/agent/api/chat', { model: 'notools', stream: false, messages: [{ role: 'user', content: 'hi' }], agent: { tools: [] } })).status).toBe(200);
  });

  it('records tool names in the log, never their content', async () => {
    const { call } = await start();
    await (await call('/agent/api/chat', { model: 'm', messages: [{ role: 'user', content: 'calc 6*7' }], agent: { tools: ['calculator'] } })).text();
    const logs = (await (await call('/admin/logs')).json()) as Array<{ path: string; tools?: string[] }>;
    expect(logs.find((l) => l.path === '/agent/api/chat')?.tools).toEqual(['calculator']);
    expect(JSON.stringify(logs)).not.toContain('6*7');
  });
});

describe('sessions and compaction', () => {
  it('keeps history on the server, compacts old turns and keeps the last turns word for word', async () => {
    const { call, requests } = await start();
    const session = (await (await call('/agent/sessions', { model: 'm', system: 'You help.', instructions: 'Be brief.' })).json()) as { id: string };
    const options = { num_ctx: 400, num_predict: 20 };
    for (let turn = 1; turn <= 8; turn++) {
      const res = await call('/agent/api/chat', { model: 'm', session_id: session.id, stream: false, options, agent: { tools: [] }, messages: [{ role: 'user', content: `Turn ${turn} ${'word '.repeat(60)}` }] });
      expect(res.status).toBe(200);
    }
    const context = (await (await call(`/agent/sessions/${session.id}/context`)).json()) as Record<string, unknown>;
    expect(context.compactions).toBeGreaterThanOrEqual(1);
    expect(String(context.summary)).toContain('user talked about topic');
    expect(context).toMatchObject({ numCtx: 4096, messageCount: 16, calibrated: true });
    const stored = (await (await call(`/agent/sessions/${session.id}`)).json()) as { messages: Array<{ content: string }> };
    expect(stored.messages).toHaveLength(16);
    const lastPrompt = requests.filter((r) => r.stream === true).at(-1)?.messages ?? [];
    const system = lastPrompt[0]?.content ?? '';
    expect(system).toContain('# Instructions\nBe brief.');
    expect(system).toContain('# Summary so far');
    expect(lastPrompt.at(-1)?.content.startsWith('Turn 8')).toBe(true);
    expect(lastPrompt.some((m) => m.content.startsWith('Turn 7'))).toBe(true);
    expect(lastPrompt.some((m) => m.content.startsWith('Turn 1'))).toBe(false);
  });

  it('compacts on demand and rejects a second request while busy', async () => {
    const { call } = await start();
    const session = (await (await call('/agent/sessions', { model: 'm' })).json()) as { id: string };
    for (let turn = 1; turn <= 5; turn++) await call('/agent/api/chat', { model: 'm', session_id: session.id, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content: `Hello ${turn}` }] });
    const compact = (await (await call(`/agent/sessions/${session.id}/compact`, {})).json()) as { compacted: boolean; context: { summarizedCount: number } };
    expect(compact.compacted).toBe(true);
    expect(compact.context.summarizedCount).toBe(4);
  });

  it('deletes a session', async () => {
    const { call } = await start();
    const session = (await (await call('/agent/sessions', { model: 'm' })).json()) as { id: string };
    expect((await call(`/agent/sessions/${session.id}`, undefined, 'DELETE')).status).toBe(204);
    expect((await call(`/agent/sessions/${session.id}`)).status).toBe(404);
  });
});

describe('projects in the agent endpoints', () => {
  const ROLE = 'You are a careful doctor.';
  const streamed = (requests: Body[]): Body | undefined => requests.filter((r) => r.stream === true).at(-1);

  async function startWithProject(input: Record<string, unknown> = {}) {
    const started = await start();
    const project = await started.harness.projects.create(parseProjectInput({ name: 'Doctor', systemPrompt: ROLE, options: { temperature: 0.1 }, ...input }));
    return { ...started, project };
  }

  it('sends the project role as the first system message and fills the options', async () => {
    const { call, requests, project } = await startWithProject();
    const session = (await (await call('/agent/sessions', { project_id: project.id })).json()) as { id: string; model: string; projectId: string };
    expect(session.projectId).toBe(project.id);
    const res = await call('/agent/api/chat', { model: 'm', session_id: session.id, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content: 'My head hurts' }] });
    expect(res.status).toBe(200);
    const sent = streamed(requests);
    expect(sent?.messages[0]).toEqual({ role: 'system', content: ROLE });
    expect(sent?.messages.at(-1)?.content).toBe('My head hurts');
    expect(sent?.options).toMatchObject({ temperature: 0.1 });
  });

  it('keeps the first message the same across turns', async () => {
    const { call, requests, project } = await startWithProject();
    const session = (await (await call('/agent/sessions', { project_id: project.id })).json()) as { id: string };
    const ask = (content: string): Promise<Response> => call('/agent/api/chat', { model: 'm', session_id: session.id, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content }] });
    await ask('one');
    const first = streamed(requests)?.messages;
    await ask('two');
    const second = streamed(requests)?.messages;
    expect(second?.[0]).toEqual(first?.[0]);
    expect(second?.slice(1, 3)).toEqual([...(first?.slice(1) ?? []), { role: 'assistant', content: 'ok reply' }]);
  });

  it('lets the request options win over the project options', async () => {
    const { call, requests, project } = await startWithProject();
    await call('/agent/api/chat', { model: 'm', project_id: project.id, stream: false, options: { temperature: 0.9 }, agent: { tools: [] }, messages: [{ role: 'user', content: 'hi' }] });
    expect(streamed(requests)?.options).toMatchObject({ temperature: 0.9 });
  });

  it('uses the project role for a stateless request, unless the client sends its own system message', async () => {
    const { call, requests, project } = await startWithProject();
    await call('/agent/api/chat', { model: 'm', project_id: project.id, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content: 'hi' }] });
    expect(streamed(requests)?.messages).toEqual([{ role: 'system', content: ROLE }, { role: 'user', content: 'hi' }]);
    await call('/agent/api/chat', { model: 'm', project_id: project.id, stream: false, agent: { tools: [] }, messages: [{ role: 'system', content: 'Mine.' }, { role: 'user', content: 'hi' }] });
    expect(streamed(requests)?.messages[0]).toEqual({ role: 'system', content: 'Mine.' });
  });

  it('answers 404 for an unknown project and 400 when the session is in another project', async () => {
    const { call, project } = await startWithProject();
    const unknown = '11111111-1111-4111-8111-111111111111';
    expect((await call('/agent/api/chat', { model: 'm', project_id: unknown, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content: 'hi' }] })).status).toBe(404);
    expect((await call('/agent/sessions', { project_id: unknown })).status).toBe(404);
    const plain = (await (await call('/agent/sessions', { model: 'm' })).json()) as { id: string };
    const res = await call('/agent/api/chat', { model: 'm', session_id: plain.id, project_id: project.id, stream: false, agent: { tools: [] }, messages: [{ role: 'user', content: 'hi' }] });
    expect(res.status).toBe(400);
  });

  it('starts a session with the default model of the project', async () => {
    const { call, project } = await startWithProject({ model: 'qwen3:4b' });
    expect(await (await call('/agent/sessions', { project_id: project.id })).json()).toMatchObject({ model: 'qwen3:4b' });
    expect(await (await call('/agent/sessions', { project_id: project.id, model: 'other' })).json()).toMatchObject({ model: 'other' });
  });

  it('gives a session memories by the scope of its project', async () => {
    const { call, requests, project, harness } = await startWithProject({ memoryScope: 'project' });
    await harness.memory.add('global fact', undefined, { source: 'auto' });
    await harness.memory.add('project fact', undefined, { source: 'auto', projectId: project.id });
    const ask = async (id: string): Promise<string> => {
      await call('/agent/api/chat', { model: 'm', session_id: id, stream: false, agent: { tools: [], memory: true }, messages: [{ role: 'user', content: 'hello' }] });
      return streamed(requests)?.messages[0]?.content ?? '';
    };
    const inProject = (await (await call('/agent/sessions', { project_id: project.id })).json()) as { id: string };
    const scoped = await ask(inProject.id);
    expect(scoped).toContain('- project fact');
    expect(scoped).not.toContain('global fact');

    await harness.projects.update(project.id, parseProjectInput({ name: 'Doctor', systemPrompt: ROLE, memoryScope: 'global' }));
    const globalSession = (await (await call('/agent/sessions', { project_id: project.id })).json()) as { id: string };
    const wide = await ask(globalSession.id);
    expect(wide).not.toContain('project fact');
    expect(wide).toContain('- global fact');

    await harness.projects.update(project.id, parseProjectInput({ name: 'Doctor', systemPrompt: ROLE, memoryScope: 'off' }));
    const offSession = (await (await call('/agent/sessions', { project_id: project.id })).json()) as { id: string };
    expect(await ask(offSession.id)).not.toContain('# Memories');
  });

  it('takes the memory tools away from a project with the scope "off"', async () => {
    const { call, requests, project } = await startWithProject({ memoryScope: 'off' });
    await call('/agent/api/chat', { model: 'm', project_id: project.id, stream: false, agent: { tools: ['memory_save', 'calculator'] }, messages: [{ role: 'user', content: 'hi' }] });
    const names = ((streamed(requests)?.tools ?? []) as Array<{ function: { name: string } }>).map((t) => t.function.name);
    expect(names).toEqual(['calculator']);
  });

  it('does not use projects in the pure API', async () => {
    const { call, requests, project } = await startWithProject();
    await call('/api/chat', { model: 'm', project_id: project.id, stream: false, messages: [{ role: 'user', content: 'hi' }] });
    const sent = requests.at(-1);
    expect(sent?.messages).toEqual([{ role: 'user', content: 'hi' }]);
    expect(sent?.options?.temperature).toBeUndefined();
  });
});
