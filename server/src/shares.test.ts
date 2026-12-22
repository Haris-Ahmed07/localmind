import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { ChatStore, parseChatInput } from './chats.js';
import type { Config } from './config.js';
import { PresetStore } from './presets.js';
import { PromptStore } from './prompts.js';
import { RequestLog } from './requestLog.js';
import { isShareId, ShareStore, snapshotOf } from './shares.js';
import { TurboManager } from './turbo/manager.js';
import { ProfileStore } from './turbo/profiles.js';

const API_KEY = 'secret-key-123';
const closers: Array<() => Promise<void>> = [];

async function startApp() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'shares-'));
  const ollamaUrl = 'http://127.0.0.1:1';
  const config: Config = { host: '127.0.0.1', port: 3000, ollamaUrl, apiKey: API_KEY, corsOrigins: '*', dataDir, turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: dataDir }, search: { provider: 'auto', searxngUrl: null, braveApiKey: null } };
  const chats = new ChatStore(path.join(dataDir, 'chats'));
  const turboProfiles = new ProfileStore(path.join(dataDir, 'turbo.json'));
  const library = { prompts: new PromptStore(path.join(dataDir, 'prompts.json')), shares: new ShareStore(path.join(dataDir, 'shares')) };
  const app = createApp({
    config, presets: new PresetStore(path.join(dataDir, 'presets.json')), log: new RequestLog(), chats,
    turbo: new TurboManager(config.turbo, turboProfiles, ollamaUrl), turboProfiles, library, webDist: path.join(dataDir, 'none'),
  });
  const server: Server = createServer(app);
  const port = await new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
  closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  return { url: `http://127.0.0.1:${port}`, chats, dataDir };
}

afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

const auth = { authorization: `Bearer ${API_KEY}`, 'content-type': 'application/json' };
const makeChat = (chats: ChatStore, title: string, secret: string) =>
  chats.create(parseChatInput({
    title, model: 'm', settings: { system: 'private system prompt' },
    messages: [{ role: 'user', content: `hello ${secret}`, images: ['data:image/png;base64,AAAA'] }, { role: 'assistant', content: `answer ${secret}`, thinking: 'because', toolCalls: [{ name: 'files', arguments: {}, result: 'C:/secret.txt', ok: true }] }],
  }));

describe('snapshotOf', () => {
  it('copies the text only and leaves out the system prompt, images and tool results', async () => {
    const { chats } = await startApp();
    const snapshot = snapshotOf(await makeChat(chats, 'T', 'one'), 'a'.repeat(32), 'now');
    const text = JSON.stringify(snapshot);
    expect(snapshot.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(snapshot.messages[1]?.thinking).toBe('because');
    for (const hidden of ['private system prompt', 'AAAA', 'secret.txt', 'projectId']) expect(text).not.toContain(hidden);
  });
});

describe('share links', () => {
  it('makes a random 128 bit id', async () => {
    const { chats, dataDir } = await startApp();
    const store = new ShareStore(path.join(dataDir, 'ids'));
    const chat = await makeChat(chats, 'T', 'x');
    const ids = await Promise.all(Array.from({ length: 5 }, () => store.create(chat).then((share) => share.id)));
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(isShareId(id)).toBe(true);
  });

  it('answers not found when the file is gone but the index still lists it', async () => {
    const { chats, dataDir } = await startApp();
    const dir = path.join(dataDir, 'gone');
    const store = new ShareStore(dir);
    const { id } = await store.create(await makeChat(chats, 'T', 'x'));
    rmSync(path.join(dir, `${id}.json`));
    await expect(store.get(id)).rejects.toMatchObject({ status: 404 });
  });

  it('opens without the API key, shows only that chat, and is a copy', async () => {
    const { url, chats } = await startApp();
    const shared = await makeChat(chats, 'Shared chat', 'visible');
    await makeChat(chats, 'Other chat', 'hidden-other');
    const created = await fetch(`${url}/admin/shares`, { method: 'POST', headers: auth, body: JSON.stringify({ chatId: shared.id }) });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const page = await fetch(`${url}/public/shares/${id}`);
    expect(page.status).toBe(200);
    expect(page.headers.get('cache-control')).toBe('no-store');
    const body = await page.text();
    expect(body).toContain('answer visible');
    expect(body).not.toContain('hidden-other');
    expect(body).not.toContain(shared.id);

    // A later change of the chat does not change the link.
    await chats.update(shared.id, parseChatInput({ title: 'Changed', model: 'm', messages: [{ role: 'user', content: 'new text' }] }));
    expect(await (await fetch(`${url}/public/shares/${id}`)).text()).not.toContain('new text');
  });

  it('does not reach a chat by its chat id or by a guessed id', async () => {
    const { url, chats } = await startApp();
    const chat = await makeChat(chats, 'Private', 'secret-text');
    expect((await fetch(`${url}/public/shares/${chat.id}`)).status).toBe(404);
    expect((await fetch(`${url}/public/shares/${'0'.repeat(32)}`)).status).toBe(404);
    expect((await fetch(`${url}/public/shares/..%2Fchats%2F${chat.id}`)).status).toBe(404);
    expect((await fetch(`${url}/public/chats/${chat.id}`)).status).toBe(404);
  });

  it('stops working after a revoke', async () => {
    const { url, chats } = await startApp();
    const chat = await makeChat(chats, 'Temp', 'x');
    const { id } = (await (await fetch(`${url}/admin/shares`, { method: 'POST', headers: auth, body: JSON.stringify({ chatId: chat.id }) })).json()) as { id: string };
    expect(((await (await fetch(`${url}/admin/shares`, { headers: auth })).json()) as unknown[]).length).toBe(1);
    expect((await fetch(`${url}/admin/shares/${id}`, { method: 'DELETE', headers: auth })).status).toBe(204);
    expect((await fetch(`${url}/public/shares/${id}`)).status).toBe(404);
    expect((await fetch(`${url}/admin/shares/${id}`, { method: 'DELETE', headers: auth })).status).toBe(404);
  });

  it('keeps the management routes behind the API key', async () => {
    const { url, chats } = await startApp();
    const chat = await makeChat(chats, 'T', 'x');
    expect((await fetch(`${url}/admin/shares`)).status).toBe(401);
    expect((await fetch(`${url}/admin/shares`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chatId: chat.id }) })).status).toBe(401);
    expect((await fetch(`${url}/admin/prompts`)).status).toBe(401);
  });

  it('survives a restart of the store', async () => {
    const { chats, dataDir } = await startApp();
    const store = new ShareStore(path.join(dataDir, 'again'));
    const { id } = await store.create(await makeChat(chats, 'Kept', 'x'));
    const reopened = new ShareStore(path.join(dataDir, 'again'));
    expect((await reopened.get(id)).title).toBe('Kept');
    await reopened.revoke(id);
    await expect(new ShareStore(path.join(dataDir, 'again')).get(id)).rejects.toMatchObject({ status: 404 });
  });
});

describe('prompt routes', () => {
  it('lists, adds, edits and deletes through the API', async () => {
    const { url } = await startApp();
    const added = await fetch(`${url}/admin/prompts`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Mine', command: 'mine', text: 'Hi {{input}}' }) });
    expect(added.status).toBe(201);
    const prompt = (await added.json()) as { id: string; command: string };
    expect(prompt.command).toBe('/mine');
    expect((await fetch(`${url}/admin/prompts`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Bad', command: '/compact', text: 'x' }) })).status).toBe(400);
    expect((await fetch(`${url}/admin/prompts/${prompt.id}`, { method: 'PUT', headers: auth, body: JSON.stringify({ name: 'Mine', command: '/mine', text: 'Changed' }) })).status).toBe(200);
    expect((await fetch(`${url}/admin/prompts/${prompt.id}`, { method: 'DELETE', headers: auth })).status).toBe(204);
    expect((await fetch(`${url}/admin/prompts/not-an-id`, { method: 'DELETE', headers: auth })).status).toBe(400);
  });
});
