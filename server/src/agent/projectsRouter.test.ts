import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatStore, parseChatInput } from '../chats.js';
import { errorHandler } from '../errors.js';
import { ProjectUploads } from '../knowledge/projectUpload.js';
import { KnowledgeStore } from '../knowledge/store.js';
import { MemoryStore } from '../memory/store.js';
import { collectionNameFor, parseProjectInput, ProjectStore } from '../projects.js';
import { createProjectsRouter } from './projectsRouter.js';

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

/** The router on real stores in a temp folder. The embedder is a stub, so no model loads. */
async function start() {
  const dir = mkdtempSync(path.join(tmpdir(), 'projects-router-'));
  const projects = new ProjectStore(path.join(dir, 'projects.json'));
  const chats = new ChatStore(path.join(dir, 'chats'));
  const knowledge = new KnowledgeStore(path.join(dir, 'knowledge'));
  const memory = new MemoryStore(path.join(dir, 'memory.json'));
  const uploads = new ProjectUploads({ store: knowledge, embed: async (texts) => texts.map(() => [1, 0]), projects, memory, ensureEmbeddingModel: async () => undefined });
  const app = express();
  app.use('/agent', createProjectsRouter({ projects, chats, uploads }));
  app.use(errorHandler);
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/agent`;
  const call = (route: string, method = 'GET', body?: unknown): Promise<Response> =>
    fetch(`${base}${route}`, { method, headers: { 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const chatIn = (title: string, projectId?: string) => chats.create(parseChatInput({ title, model: 'm', messages: [] }), projectId);
  return { call, projects, chats, knowledge, memory, chatIn, base };
}

describe('project routes', () => {
  it('creates, reads, updates and lists projects with their chat count', async () => {
    const { call, chatIn } = await start();
    const created = (await (await call('/projects', 'POST', { name: 'Doctor', systemPrompt: 'Be careful.' })).json()) as { id: string; chatCount: number };
    expect(created.chatCount).toBe(0);
    await chatIn('One', created.id);
    const read = (await (await call(`/projects/${created.id}`)).json()) as { name: string; chatCount: number };
    expect(read).toMatchObject({ name: 'Doctor', chatCount: 1 });
    const put = await call(`/projects/${created.id}`, 'PUT', { name: 'Doctor 2', memoryScope: 'off' });
    expect(await put.json()).toMatchObject({ name: 'Doctor 2', memoryScope: 'off', chatCount: 1 });
    expect(((await (await call('/projects')).json()) as unknown[]).length).toBe(1);
  });

  it('answers 400 for bad input and 404 for an unknown project', async () => {
    const { call } = await start();
    expect((await call('/projects', 'POST', { name: '' })).status).toBe(400);
    expect((await call('/projects/not-a-uuid')).status).toBe(400);
    expect((await call('/projects/11111111-1111-4111-8111-111111111111')).status).toBe(404);
  });

  it('serves the starter templates', async () => {
    const { call } = await start();
    const templates = (await (await call('/project-templates')).json()) as Array<{ name: string }>;
    expect(templates.map((t) => t.name)).toContain('Doctor');
  });

  it('lists the chats of one project', async () => {
    const { call, projects, chatIn } = await start();
    const a = await projects.create(parseProjectInput({ name: 'A' }));
    const b = await projects.create(parseProjectInput({ name: 'B' }));
    await chatIn('In A', a.id);
    await chatIn('In B', b.id);
    const page = (await (await call(`/projects/${a.id}/chats`)).json()) as { total: number; items: Array<{ title: string }> };
    expect(page.items.map((c) => c.title)).toEqual(['In A']);
  });
});

describe('moving a chat', () => {
  it('moves a chat into a project and out again', async () => {
    const { call, projects, chats, chatIn } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const chat = await chatIn('Loose');
    expect(await (await call(`/sessions/${chat.id}/project`, 'PUT', { project_id: project.id })).json()).toEqual({ id: chat.id, projectId: project.id });
    expect((await chats.get(chat.id)).projectId).toBe(project.id);
    await call(`/sessions/${chat.id}/project`, 'PUT', { project_id: null });
    expect((await chats.get(chat.id)).projectId).toBeUndefined();
  });

  it('refuses an unknown project, a missing field and an unknown chat', async () => {
    const { call, chatIn } = await start();
    const chat = await chatIn('Loose');
    expect((await call(`/sessions/${chat.id}/project`, 'PUT', { project_id: '11111111-1111-4111-8111-111111111111' })).status).toBe(404);
    expect((await call(`/sessions/${chat.id}/project`, 'PUT', {})).status).toBe(400);
    expect((await call(`/sessions/${chat.id}/project`, 'PUT', { project_id: 'x' })).status).toBe(400);
    expect((await call('/sessions/11111111-1111-4111-8111-111111111111/project', 'PUT', { project_id: null })).status).toBe(404);
  });
});

describe('deleting a project', () => {
  it('does not delete a project with chats until the caller chooses, and deletes nothing meanwhile', async () => {
    const { call, projects, chats, chatIn } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const chat = await chatIn('Keep me', project.id);
    const res = await call(`/projects/${project.id}`, 'DELETE');
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toMatch(/chats=move/);
    expect((await call(`/projects/${project.id}?chats=maybe`, 'DELETE')).status).toBe(400);
    expect(projects.find(project.id)).not.toBeNull();
    expect((await chats.get(chat.id)).title).toBe('Keep me');
  });

  it('moves the chats out and keeps them', async () => {
    const { call, projects, chats, chatIn } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const chat = await chatIn('Keep me', project.id);
    const res = await call(`/projects/${project.id}?chats=move`, 'DELETE');
    expect(await res.json()).toEqual({ deletedChats: 0, movedChats: 1 });
    expect(projects.find(project.id)).toBeNull();
    const kept = await chats.get(chat.id);
    expect(kept.projectId).toBeUndefined();
    expect(kept.title).toBe('Keep me');
  });

  it('deletes the chats of the project only, when the caller asks for it', async () => {
    const { call, projects, chats, chatIn } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const other = await projects.create(parseProjectInput({ name: 'B' }));
    const inside = await chatIn('Inside', project.id);
    const outside = await chatIn('Outside', other.id);
    const loose = await chatIn('Loose');
    expect(await (await call(`/projects/${project.id}?chats=delete`, 'DELETE')).json()).toEqual({ deletedChats: 1, movedChats: 0 });
    await expect(chats.get(inside.id)).rejects.toThrow(/not found/);
    expect((await chats.get(outside.id)).title).toBe('Outside');
    expect((await chats.get(loose.id)).title).toBe('Loose');
  });

  it('deletes an empty project without a choice', async () => {
    const { call, projects } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    expect((await call(`/projects/${project.id}`, 'DELETE')).status).toBe(200);
    expect(projects.find(project.id)).toBeNull();
  });
});

describe('deleting a project with its data', () => {
  it('removes the knowledge collection and the memories of the project only', async () => {
    const { call, base, projects, knowledge, memory } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const other = await projects.create(parseProjectInput({ name: 'B' }));
    await fetch(`${base}/projects/${project.id}/files?filename=a.txt`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: 'text' });
    await memory.add('project fact', undefined, { source: 'auto', projectId: project.id });
    await memory.add('other fact', undefined, { source: 'auto', projectId: other.id });
    await memory.add('global fact');
    const collection = collectionNameFor(project.id);
    expect(knowledge.has(collection)).toBe(true);
    expect((await call(`/projects/${project.id}`, 'DELETE')).status).toBe(200);
    expect(knowledge.has(collection)).toBe(false);
    expect(memory.list().map((m) => m.text).sort()).toEqual(['global fact', 'other fact']);
  });
});

describe('project files', () => {
  it('creates the collection with the first file and links it to the project', async () => {
    const { base, projects, knowledge } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const upload = (name: string, text: string): Promise<Response> =>
      fetch(`${base}/projects/${project.id}/files?filename=${name}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: text });
    const first = await upload('notes.txt', 'The red house is at the end of the road.');
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ name: 'notes.txt', embedded: true });
    const collection = collectionNameFor(project.id);
    expect(projects.get(project.id).collection).toBe(collection);
    expect(knowledge.documents(collection).map((d) => d.name)).toEqual(['notes.txt']);
    await upload('more.txt', 'A second file.');
    expect(knowledge.documents(collection)).toHaveLength(2);
  });

  it('refuses an empty body, a missing name and an unknown project', async () => {
    const { base, projects } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const post = (id: string, query: string, body: string): Promise<Response> =>
      fetch(`${base}/projects/${id}/files${query}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body });
    expect((await post(project.id, '?filename=a.txt', '')).status).toBe(400);
    expect((await post(project.id, '', 'text')).status).toBe(400);
    expect((await post('11111111-1111-4111-8111-111111111111', '?filename=a.txt', 'text')).status).toBe(404);
  });

  it('removes a new collection when the project cannot be saved', async () => {
    const { base, projects, knowledge } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    vi.spyOn(projects, 'mutate').mockRejectedValueOnce(new Error('disk full'));
    const res = await fetch(`${base}/projects/${project.id}/files?filename=a.txt`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: 'text' });
    expect(res.status).toBe(500);
    expect(knowledge.has(collectionNameFor(project.id))).toBe(false);
  });

  it('removes only the new document when the collection already exists', async () => {
    const { base, projects, knowledge } = await start();
    const project = await projects.create(parseProjectInput({ name: 'A' }));
    const upload = (name: string): Promise<Response> =>
      fetch(`${base}/projects/${project.id}/files?filename=${name}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: 'text' });
    // A parallel upload made the collection, but the project does not know it yet.
    await knowledge.create(collectionNameFor(project.id));
    await knowledge.addDocument(collectionNameFor(project.id), 'first.txt', 'text', async (texts) => texts.map(() => [1, 0]));
    vi.spyOn(projects, 'mutate').mockRejectedValueOnce(new Error('disk full'));
    expect((await upload('second.txt')).status).toBe(500);
    expect(knowledge.documents(collectionNameFor(project.id)).map((d) => d.name)).toEqual(['first.txt']);
  });
});
