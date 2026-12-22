import express, { Router } from 'express';
import type { Config } from './config.js';
import { chatToMarkdown, isChatId, NO_PROJECT, parseChatInput, parseProjectId, type ChatStore } from './chats.js';
import { HttpError } from './errors.js';
import { readGpu } from './gpu.js';
import { lanAddresses } from './network.js';
import { ollamaGet } from './ollama.js';
import { createHarnessAdminRouter, type HarnessAdminDeps } from './harness/adminRouter.js';
import { createTurboAdminRouter } from './turbo/adminRouter.js';
import type { TurboManager } from './turbo/manager.js';
import type { ProfileStore } from './turbo/profiles.js';
import { isPlainObject, PresetStore, PresetValidationError, validateModelName, validatePreset } from './presets.js';
import type { ProjectStore } from './projects.js';
import type { RequestLog } from './requestLog.js';

const DEFAULT_LOG_LIMIT = 100;
const MAX_LOG_LIMIT = 500;
const BODY_LIMIT = '50mb';

export interface AdminDeps {
  config: Config;
  presets: PresetStore;
  log: RequestLog;
  chats: ChatStore;
  projects: ProjectStore;
  turbo: TurboManager;
  turboProfiles: ProfileStore;
  harness: HarnessAdminDeps;
}

function parseLimit(raw: unknown): number {
  if (typeof raw !== 'string') return DEFAULT_LOG_LIMIT;
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'limit must be a positive integer');
  return Math.min(limit, MAX_LOG_LIMIT);
}

function validated<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof PresetValidationError) throw new HttpError(400, error.message);
    throw error;
  }
}

export function createAdminRouter({ config, presets, log, chats, projects, turbo, turboProfiles, harness }: AdminDeps): Router {
  const router = Router();
  router.use(express.json({ limit: BODY_LIMIT }));

  router.get('/info', async (_req, res) => {
    const version = await ollamaGet(config.ollamaUrl, '/api/version');
    const ollamaVersion = typeof version?.version === 'string' ? version.version : null;
    res.json({
      lanAddresses: lanAddresses(),
      port: config.port,
      authEnabled: config.apiKey !== null,
      ollama: ollamaVersion === null ? { reachable: false } : { reachable: true, version: ollamaVersion },
    });
  });

  router.use('/turbo', createTurboAdminRouter(config.turbo, turbo, turboProfiles));
  router.use(createHarnessAdminRouter(harness));

  router.get('/gpu', async (_req, res) => {
    res.json(await readGpu());
  });

  router.get('/presets', (_req, res) => {
    res.json(presets.all());
  });

  router.put('/presets/:model', async (req, res) => {
    const model = validated(() => validateModelName(req.params.model));
    const preset = validated(() => validatePreset(req.body));
    await presets.set(model, preset);
    res.json(preset);
  });

  router.delete('/presets/:model', async (req, res) => {
    const model = validated(() => validateModelName(req.params.model));
    if (!(await presets.remove(model))) throw new HttpError(404, `No preset for "${model}"`);
    res.status(204).end();
  });

  router.get('/logs', (req, res) => {
    res.json(log.latest(parseLimit(req.query.limit)));
  });

  const MAX_CHAT_PAGE = 200;
  const chatId = (value: unknown): string => {
    if (!isChatId(value)) throw new HttpError(400, 'Chat id must be a UUID');
    return value;
  };
  const intParam = (raw: unknown, fallback: number, max: number): number => {
    if (typeof raw !== 'string') return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) throw new HttpError(400, 'limit and offset must be non-negative integers');
    return Math.min(value, max);
  };

  router.get('/chats', async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : '';
    // "project" is a project id, or "none" for the chats that are in no project.
    const project = typeof req.query.project === 'string' ? req.query.project : undefined;
    if (project !== undefined && project !== NO_PROJECT) parseProjectId(project);
    res.json(await chats.list(query, intParam(req.query.limit, 50, MAX_CHAT_PAGE), intParam(req.query.offset, 0, Number.MAX_SAFE_INTEGER), project, (id) => projects.find(id) !== null));
  });

  router.post('/chats', async (req, res) => {
    const projectId = parseProjectId(isPlainObject(req.body) ? req.body.projectId : undefined);
    if (projectId !== undefined) projects.get(projectId);
    res.status(201).json(await chats.create(parseChatInput(req.body), projectId));
  });

  router.delete('/chats', async (req, res) => {
    if (req.query.confirm !== 'true') throw new HttpError(400, 'Add ?confirm=true to delete all chats');
    res.json({ deleted: await chats.removeAll() });
  });

  router.get('/chats/:id/export', async (req, res) => {
    const chat = await chats.get(chatId(req.params.id));
    const format = req.query.format ?? 'json';
    if (format !== 'md' && format !== 'json') throw new HttpError(400, 'format must be md or json');
    const name = `chat-${chat.id}.${format}`;
    res.setHeader('content-disposition', `attachment; filename="${name}"`);
    if (format === 'md') res.type('text/markdown; charset=utf-8').send(chatToMarkdown(chat));
    else res.json(chat);
  });

  router.get('/chats/:id', async (req, res) => {
    res.json(await chats.get(chatId(req.params.id)));
  });

  router.put('/chats/:id', async (req, res) => {
    res.json(await chats.update(chatId(req.params.id), parseChatInput(req.body)));
  });

  router.patch('/chats/:id', async (req, res) => {
    const title: unknown = req.body?.title;
    if (typeof title !== 'string' || title.trim() === '') throw new HttpError(400, '"title" must be a non-empty string');
    res.json(await chats.rename(chatId(req.params.id), title.trim()));
  });

  router.delete('/chats/:id', async (req, res) => {
    await chats.remove(chatId(req.params.id));
    res.status(204).end();
  });

  return router;
}
