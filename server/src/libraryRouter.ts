import express, { Router } from 'express';
import { isChatId, type ChatStore } from './chats.js';
import { HttpError } from './errors.js';
import { isPlainObject } from './presets.js';
import { parsePromptInput, type PromptStore } from './prompts.js';
import type { ShareStore } from './shares.js';

const BODY_LIMIT = '1mb';

function idParam(raw: string | string[] | undefined): string {
  if (typeof raw !== 'string' || !isChatId(raw)) throw new HttpError(400, 'The id must be a UUID');
  return raw;
}

/** Admin routes (they need the API key): the prompt library and the list of shared links. */
export function createLibraryRouter({ prompts, shares, chats }: { prompts: PromptStore; shares: ShareStore; chats: ChatStore }): Router {
  const router = Router();
  router.use(express.json({ limit: BODY_LIMIT }));

  router.get('/prompts', (_req, res) => {
    res.json(prompts.list());
  });
  router.post('/prompts', async (req, res) => {
    res.status(201).json(await prompts.create(parsePromptInput(req.body)));
  });
  router.put('/prompts/:id', async (req, res) => {
    res.json(await prompts.update(idParam(req.params.id), parsePromptInput(req.body)));
  });
  router.delete('/prompts/:id', async (req, res) => {
    await prompts.remove(idParam(req.params.id));
    res.status(204).end();
  });

  router.get('/shares', (_req, res) => {
    res.json(shares.list());
  });
  router.post('/shares', async (req, res) => {
    const chatId = isPlainObject(req.body) ? req.body.chatId : undefined;
    if (!isChatId(chatId)) throw new HttpError(400, '"chatId" must be a chat id (UUID)');
    res.status(201).json(await shares.create(await chats.get(chatId)));
  });
  router.delete('/shares/:id', async (req, res) => {
    await shares.revoke(req.params.id);
    res.status(204).end();
  });
  return router;
}

/** Public route, no API key. It serves one snapshot by its random id and nothing else. */
export function createPublicShareRouter(shares: ShareStore): Router {
  const router = Router();
  router.get('/shares/:id', async (req, res) => {
    const share = await shares.get(req.params.id);
    // A revoked link must stop working at once, so nothing may keep a copy.
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-robots-tag', 'noindex');
    res.json(share);
  });
  return router;
}
