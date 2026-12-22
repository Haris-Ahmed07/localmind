import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT_TEMPLATES } from './projectTemplates.js';
import {
  collectionNameFor, MAX_SYSTEM_PROMPT_CHARS, parseProjectInput, parseProjectMap, ProjectNotFoundError, ProjectStore, ProjectValidationError,
} from './projects.js';

const file = (): string => path.join(mkdtempSync(path.join(tmpdir(), 'projects-')), 'projects.json');
const input = (name: string) => parseProjectInput({ name, systemPrompt: 'You are helpful.' });

describe('parseProjectInput', () => {
  it('fills defaults and trims the name', () => {
    expect(parseProjectInput({ name: '  Doctor  ' })).toEqual({ name: 'Doctor', icon: 'Folder', description: '', systemPrompt: '', memoryScope: 'global' });
  });

  it('keeps the optional defaults when they are valid', () => {
    const parsed = parseProjectInput({ name: 'A', icon: '🩺', model: 'qwen3:4b', think: true, options: { temperature: 0.2, num_ctx: 8192 }, memoryScope: 'project' });
    expect(parsed).toMatchObject({ icon: '🩺', model: 'qwen3:4b', think: true, options: { temperature: 0.2, num_ctx: 8192 }, memoryScope: 'project' });
  });

  it('drops an empty model and ignores fields that the server owns', () => {
    const parsed = parseProjectInput({ name: 'A', model: '', id: 'x', collection: 'other', createdAt: 'now' });
    expect(parsed).not.toHaveProperty('model');
    expect(parsed).not.toHaveProperty('id');
    expect(parsed).not.toHaveProperty('collection');
  });

  it('rejects bad input with a 400', () => {
    const bad: unknown[] = [
      null, [], { name: '' }, { name: '   ' }, { name: 5 }, { name: 'x'.repeat(81) },
      { name: 'A', icon: '' }, { name: 'A', description: 'x'.repeat(501) },
      { name: 'A', systemPrompt: 'x'.repeat(MAX_SYSTEM_PROMPT_CHARS + 1) },
      { name: 'A', memoryScope: 'everywhere' }, { name: 'A', think: 'yes' }, { name: 'A', options: 'hot' },
      { name: 'A', options: { temperature: 3 } }, { name: 'A', options: { temperature: Number.NaN } },
      { name: 'A', options: { num_ctx: 100 } }, { name: 'A', options: { num_ctx: 4096.5 } },
    ];
    for (const value of bad) expect(() => parseProjectInput(value), JSON.stringify(value)).toThrow(ProjectValidationError);
  });

  it('accepts a system prompt of exactly the maximum length', () => {
    expect(parseProjectInput({ name: 'A', systemPrompt: 'x'.repeat(MAX_SYSTEM_PROMPT_CHARS) }).systemPrompt).toHaveLength(MAX_SYSTEM_PROMPT_CHARS);
  });
});

describe('starter templates', () => {
  it('has the six roles and every one is a valid project', () => {
    expect(PROJECT_TEMPLATES.map((t) => t.name)).toEqual(['Doctor', 'Teacher', 'Code reviewer', 'Translator', 'Writing coach', 'Interviewer']);
    for (const template of PROJECT_TEMPLATES) {
      expect(() => parseProjectInput(template), template.name).not.toThrow();
      expect(template.systemPrompt.length).toBeGreaterThan(200);
    }
  });

  it('tells the doctor role to send emergencies to real help', () => {
    const doctor = PROJECT_TEMPLATES.find((t) => t.id === 'doctor');
    expect(doctor?.systemPrompt).toMatch(/emergency/i);
    expect(doctor?.systemPrompt).toMatch(/not medical advice/i);
    expect(doctor?.systemPrompt).toMatch(/see a doctor/i);
  });
});

describe('parseProjectMap', () => {
  it('rejects an id that is not a UUID, a wrong inner id and a wrong shape', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const now = new Date().toISOString();
    const valid = { id, name: 'A', icon: 'Folder', description: '', systemPrompt: '', memoryScope: 'global', createdAt: now, updatedAt: now };
    expect(parseProjectMap({ [id]: valid }).get(id)?.name).toBe('A');
    expect(() => parseProjectMap({ doctor: valid })).toThrow(ProjectValidationError);
    expect(() => parseProjectMap({ [id]: { ...valid, id: 'other' } })).toThrow(ProjectValidationError);
    expect(() => parseProjectMap({ [id]: { ...valid, createdAt: undefined } })).toThrow(ProjectValidationError);
    expect(() => parseProjectMap({ [id]: { ...valid, collection: '../x' } })).toThrow(ProjectValidationError);
    expect(() => parseProjectMap({ [id]: { ...valid, memoryScope: 'bad' } })).toThrow(ProjectValidationError);
    expect(() => parseProjectMap([])).toThrow(ProjectValidationError);
  });
});

describe('ProjectStore', () => {
  it('creates, lists by name, updates and removes a project', async () => {
    const store = new ProjectStore(file());
    const b = await store.create(input('Beta'));
    await store.create(input('Alpha'));
    expect(store.list().map((p) => p.name)).toEqual(['Alpha', 'Beta']);
    const updated = await store.update(b.id, parseProjectInput({ name: 'Beta 2', model: 'm' }));
    expect(updated).toMatchObject({ id: b.id, name: 'Beta 2', model: 'm', createdAt: b.createdAt });
    expect(store.find(b.id)?.name).toBe('Beta 2');
    await store.remove(b.id);
    expect(store.find(b.id)).toBeNull();
    expect(() => store.get(b.id)).toThrow(ProjectNotFoundError);
    await expect(store.remove(b.id)).rejects.toBeInstanceOf(ProjectNotFoundError);
  });

  it('keeps the collection when the user edits the project, and drops a field that the edit leaves out', async () => {
    const store = new ProjectStore(file());
    const project = await store.create(parseProjectInput({ name: 'A', model: 'm' }));
    await store.mutate(project.id, (latest) => ({ ...latest, collection: collectionNameFor(project.id) }));
    const updated = await store.update(project.id, parseProjectInput({ name: 'A' }));
    expect(updated.collection).toBe(collectionNameFor(project.id));
    expect(updated).not.toHaveProperty('model');
  });

  it('writes the file and loads it again after a restart', async () => {
    const filePath = file();
    const project = await new ProjectStore(filePath).create(input('Saved'));
    expect(Object.keys(JSON.parse(readFileSync(filePath, 'utf8')) as object)).toEqual([project.id]);
    expect(new ProjectStore(filePath).get(project.id).name).toBe('Saved');
  });

  it('applies parallel changes without losing one', async () => {
    const store = new ProjectStore(file());
    const project = await store.create(input('Counter'));
    await Promise.all(Array.from({ length: 20 }, () => store.mutate(project.id, (latest) => ({ ...latest, description: `${latest.description}x` }))));
    expect(store.get(project.id).description).toBe('x'.repeat(20));
  });

  it('refuses a damaged file at startup', () => {
    const filePath = file();
    writeFileSync(filePath, '{"not-a-uuid":{}}');
    expect(() => new ProjectStore(filePath)).toThrow(ProjectValidationError);
  });

  it('names the collection by the project id, in a form that the knowledge store accepts', () => {
    expect(collectionNameFor('11111111-1111-4111-8111-111111111111')).toBe('project-11111111111141118111111111111111');
    expect(collectionNameFor('11111111-1111-4111-8111-111111111111')).toMatch(/^[a-z0-9][a-z0-9_-]{0,63}$/);
  });
});
