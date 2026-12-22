import express, { Router } from 'express';
import { contentDisposition, contentTypeOf } from '../knowledge/files.js';
import type { ReindexJobs } from '../knowledge/reindex.js';
import type { ToolRegistry } from '../agent/tools/registry.js';
import { tryEmbed } from '../agent/tools/knowledgeTools.js';
import { HttpError } from '../errors.js';
import { extractDocumentText, MAX_UPLOAD_BYTES } from '../knowledge/extract.js';
import type { Embedder } from '../knowledge/embed.js';
import { publicDocument, type KnowledgeStore } from '../knowledge/store.js';
import { publicMemory, validateMemoryText, type MemoryStore } from '../memory/store.js';
import { isPlainObject } from '../presets.js';
import type { ResponseCache } from './cache.js';
import type { PinManager } from './pin.js';
import type { RequestQueue } from './queue.js';
import { DEFAULT_SETTINGS, HarnessValidationError, type HarnessStore } from './settings.js';

export interface HarnessAdminDeps {
  settings: HarnessStore;
  queue: RequestQueue;
  cache: ResponseCache;
  registry: ToolRegistry;
  knowledge: KnowledgeStore;
  memory: MemoryStore;
  embed: Embedder;
  pin: PinManager;
  reindex: ReindexJobs;
  ensureEmbeddingModel: () => Promise<void>;
}

const MAX_SEARCH_RESULTS = 20;
const DEFAULT_SEARCH_RESULTS = 5;

function textBody(body: unknown, key: string): string {
  if (!isPlainObject(body) || typeof body[key] !== 'string') throw new HttpError(400, `"${key}" must be a string`);
  return body[key];
}

export function createHarnessAdminRouter(deps: HarnessAdminDeps): Router {
  const router = Router();

  router.get('/harness', (_req, res) => {
    res.json({ settings: deps.settings.get(), tools: deps.registry.status() });
  });

  router.get('/harness/web-search', async (_req, res) => {
    res.json(await deps.registry.webSearchInfo());
  });

  router.get('/harness/defaults', (_req, res) => {
    res.json(DEFAULT_SETTINGS);
  });

  router.put('/harness', async (req, res) => {
    try {
      const before = deps.settings.get().agent.embeddingModel;
      const settings = await deps.settings.update(req.body);
      void deps.pin.check();
      // A model that is set for the first time embeds the files that were saved without vectors.
      if (before === '' && settings.agent.embeddingModel !== '' && deps.reindex.unembeddedCount() > 0) deps.reindex.start('unembedded');
      res.json({ settings, tools: deps.registry.status() });
    } catch (error) {
      if (error instanceof HarnessValidationError) throw new HttpError(400, error.message);
      throw error;
    }
  });

  router.get('/queue', (_req, res) => {
    res.json(deps.queue.snapshot());
  });

  router.get('/cache', (_req, res) => {
    res.json({ enabled: deps.settings.get().cache.enabled, ...deps.cache.stats() });
  });

  router.delete('/cache', (_req, res) => {
    res.json({ cleared: deps.cache.clear() });
  });

  router.get('/knowledge', (_req, res) => {
    res.json(deps.knowledge.list());
  });

  router.post('/knowledge', async (req, res) => {
    res.status(201).json(await deps.knowledge.create(isPlainObject(req.body) ? req.body.name : undefined));
  });

  router.delete('/knowledge/:name', async (req, res) => {
    await deps.knowledge.remove(req.params.name);
    res.status(204).end();
  });

  router.get('/knowledge/:name/documents', (req, res) => {
    res.json(deps.knowledge.documents(req.params.name));
  });

  // The file is the raw request body. The name is in the query, so no multipart parser is needed.
  router.post('/knowledge/:name/documents', express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }), async (req, res) => {
    const fileName = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';
    if (fileName === '' || fileName.length > 255) throw new HttpError(400, 'Add ?filename=<name with extension>');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw new HttpError(400, 'The request body is empty. Send the file bytes.');
    const text = await extractDocumentText(fileName, req.body);
    await deps.ensureEmbeddingModel().catch(() => undefined);
    const doc = await deps.knowledge.addDocument(req.params.name, fileName, text, deps.embed, { bytes: req.body, metadata: { uploadedAt: new Date().toISOString() } });
    res.status(201).json(publicDocument(doc));
  });

  // The original file. Only PDFs open in the browser. Other types download, so an uploaded page never runs on this origin.
  router.get('/knowledge/:name/docs/:docId/file', (req, res, next) => {
    const { path: file, name } = deps.knowledge.original(req.params.name, req.params.docId);
    const inline = name.toLowerCase().endsWith('.pdf');
    res.setHeader('Content-Type', contentTypeOf(name));
    res.setHeader('Content-Disposition', contentDisposition(name, inline));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!inline) res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.sendFile(file, { dotfiles: 'allow' }, (error) => {
      if (error && !res.headersSent) next(new HttpError(404, 'The stored file is missing'));
    });
  });

  router.post('/knowledge/:name/docs/:docId/reindex', async (req, res) => {
    await deps.ensureEmbeddingModel().catch(() => undefined);
    res.json(await deps.knowledge.reindexDocument(req.params.name, req.params.docId, deps.embed));
  });

  // Starts in the background. Progress is at GET /admin/knowledge/jobs.
  router.post('/knowledge/reindex-all', async (req, res) => {
    await deps.ensureEmbeddingModel().catch(() => undefined);
    const onlyUnembedded = isPlainObject(req.body) && req.body.onlyUnembedded === true;
    res.status(202).json(deps.reindex.start(onlyUnembedded ? 'unembedded' : 'all'));
  });

  router.get('/knowledge/jobs', (_req, res) => {
    res.json({ jobs: deps.reindex.list(), unembedded: deps.reindex.unembeddedCount() });
  });

  router.delete('/knowledge/:name/documents/:id', async (req, res) => {
    await deps.knowledge.removeDocument(req.params.name, req.params.id);
    res.status(204).end();
  });

  router.post('/knowledge/search', async (req, res) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const k = typeof body.k === 'number' && Number.isInteger(body.k) ? Math.min(Math.max(body.k, 1), MAX_SEARCH_RESULTS) : DEFAULT_SEARCH_RESULTS;
    const collections = Array.isArray(body.collections) ? body.collections.filter((c): c is string => typeof c === 'string') : undefined;
    res.json(await deps.knowledge.search(textBody(body, 'query'), collections, k, deps.embed));
  });

  router.get('/memory', (_req, res) => {
    res.json({ instructions: deps.memory.instructions(), memories: deps.memory.list() });
  });

  router.put('/memory/instructions', async (req, res) => {
    res.json({ instructions: await deps.memory.setInstructions(isPlainObject(req.body) ? req.body.instructions : undefined) });
  });

  router.post('/memory/items', async (req, res) => {
    const text = validateMemoryText(isPlainObject(req.body) ? req.body.text : undefined);
    res.status(201).json(publicMemory(await deps.memory.add(text, (await tryEmbed(deps.embed, text)) ?? undefined)));
  });

  router.put('/memory/items/:id', async (req, res) => {
    const text = validateMemoryText(isPlainObject(req.body) ? req.body.text : undefined);
    res.json(publicMemory(await deps.memory.update(req.params.id, text, (await tryEmbed(deps.embed, text)) ?? undefined)));
  });

  router.delete('/memory/items/:id', async (req, res) => {
    await deps.memory.remove(req.params.id);
    res.status(204).end();
  });

  return router;
}
