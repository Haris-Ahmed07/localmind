import type { Request, RequestHandler, Response } from 'express';
import { HttpError } from '../errors.js';
import { clientIp, modelOf, requestPath, withPreset } from '../proxy.js';
import { isPlainObject, type JsonObject, type PresetStore } from '../presets.js';
import { bodyFormat, StatsCollector, type RequestLog } from '../requestLog.js';
import { cacheKey, CACHEABLE_PATHS, isCompleteBody, isDeterministic, REPLAYED_HEADERS, type ResponseCache } from './cache.js';
import { changedModels, isModelManagementPath, type CapabilityCache } from './capabilities.js';
import { clientAbort, localsOf } from './locals.js';
import { parsePriority, QueueFullError, type Priority, type RequestQueue } from './queue.js';
import { chooseModel, CLASSIFIER_INSTRUCTION, isRouterModel, routerShowEntry, ROUTER_MODEL } from './router.js';
import type { HarnessSettings } from './settings.js';
import { stripThink } from './text.js';
import { forceThink, stripThinkFields, THINK_ALWAYS_NOTICE, THINK_NOTICE } from './thinkGate.js';

const NATIVE_GENERATION = new Set(['/api/chat', '/api/generate', '/agent/api/chat']);
const OPENAI_GENERATION = new Set(['/v1/chat/completions', '/v1/completions', '/agent/v1/chat/completions']);
export const GENERATION_PATHS = new Set([...NATIVE_GENERATION, ...OPENAI_GENERATION]);
const KEEP_FOREVER = -1;
const CLASSIFIER_TOKENS = 3;
// A safety net only. Handlers release the slot themselves once the upstream request has ended.
const SLOT_GRACE_MS = 5000;

export interface HarnessMiddlewareDeps {
  settings: () => HarnessSettings;
  queue: RequestQueue;
  cache: ResponseCache;
  capabilities: CapabilityCache;
  presets: PresetStore;
  log: RequestLog;
  ollamaUrl: string;
}

function isGeneration(req: Request, path: string): boolean {
  return req.method === 'POST' && GENERATION_PATHS.has(path) && isPlainObject(req.body);
}

/** A pull, delete, copy or create changes what /api/show says. Drop the cached answer. */
export function createModelChangeWatcher(capabilities: CapabilityCache): RequestHandler {
  return (req, res, next) => {
    if (isModelManagementPath(requestPath(req))) {
      const models = changedModels(req.body);
      res.once('finish', () => models.forEach((model) => capabilities.invalidate(model)));
    }
    next();
  };
}

function hasPredictLimit(body: JsonObject, native: boolean): boolean {
  if (native) return isPlainObject(body.options) && body.options.num_predict !== undefined && body.options.num_predict !== null;
  return body.max_tokens != null || body.max_completion_tokens != null;
}

/** Background work gets a server side output cap when the client and the preset set none. */
function withPredictCap(path: string, body: JsonObject, presets: PresetStore, cap: number, thinkAllowed: boolean): JsonObject {
  const native = NATIVE_GENERATION.has(path);
  const resolved = withPreset(path.replace(/^\/agent/, ''), body, presets, thinkAllowed);
  if (hasPredictLimit(resolved, native)) return body;
  if (!native) return { ...body, max_tokens: cap };
  const options = isPlainObject(body.options) ? body.options : {};
  return { ...body, options: { ...options, num_predict: cap } };
}

async function runClassifier(ollamaUrl: string, model: string, prompt: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    signal,
    body: JSON.stringify({
      model, stream: false, think: false,
      options: { num_predict: CLASSIFIER_TOKENS, temperature: 0 },
      messages: [{ role: 'system', content: CLASSIFIER_INSTRUCTION }, { role: 'user', content: prompt }],
    }),
  });
  const data: unknown = await response.json();
  const message = isPlainObject(data) && isPlainObject(data.message) ? data.message : {};
  return typeof message.content === 'string' ? stripThink(message.content) : '';
}

/** router/auto: picks a real model and writes it into the body. Also answers /api/show for the virtual model. */
export function createRouterMiddleware(deps: HarnessMiddlewareDeps): RequestHandler {
  return async (req, res, next) => {
    const path = requestPath(req);
    if (req.method !== 'POST' || !isPlainObject(req.body) || !isRouterModel(modelOf(req.body))) {
      next();
      return;
    }
    if (path === '/api/show') {
      res.json(routerShowEntry());
      return;
    }
    if (!GENERATION_PATHS.has(path)) {
      next();
      return;
    }
    const gone = clientAbort(res);
    const priority = parsePriority(req.get('x-priority'));
    const classify = async (model: string, prompt: string): Promise<string> => {
      const slot = await deps.queue.acquire({ priority, model, path: 'router/classifier', signal: gone.signal });
      try {
        return await runClassifier(deps.ollamaUrl, model, prompt, gone.signal);
      } finally {
        slot.release();
      }
    };
    try {
      const { model } = await chooseModel(req.body, deps.settings().router, classify);
      req.body = { ...req.body, model };
      res.setHeader('x-routed-model', model);
      localsOf(res).routedFrom = ROUTER_MODEL;
      next();
    } catch (error) {
      if (gone.signal.aborted) return;
      if (error instanceof QueueFullError) sendQueueError(res, error);
      else throw error instanceof HttpError ? error : new HttpError(502, 'The router could not choose a model.');
    }
  };
}

function sendQueueError(res: Response, error: QueueFullError): void {
  res.setHeader('Retry-After', String(error.retryAfterS));
  res.status(error.status).json({ error: error.message });
}

/** Think gate, pinned keep_alive, background output cap and the request queue. */
export function createGate(deps: HarnessMiddlewareDeps): RequestHandler {
  return async (req, res, next) => {
    const path = requestPath(req);
    if (!isGeneration(req, path)) {
      next();
      return;
    }
    const settings = deps.settings();
    const locals = localsOf(res);
    const priority: Priority = parsePriority(req.get('x-priority'));
    const model = modelOf(req.body);
    let body = req.body as JsonObject;

    if (model !== null) {
      const info = await deps.capabilities.getInfo(model);
      if (info === null) {
        console.warn(`Capabilities of "${model}" are unknown (/api/show failed). The request goes on unchanged.`);
      } else if (info.thinkingMode === 'always') {
        locals.thinkMode = 'always';
        const forced = forceThink(path, body);
        body = forced.body;
        if (forced.forced) res.setHeader('X-Think-Notice', THINK_ALWAYS_NOTICE);
      } else if (info.thinkingMode === 'none') {
        locals.thinkMode = 'none';
        locals.thinkSupported = false;
        const gated = stripThinkFields(path, body);
        body = gated.body;
        if (gated.ignored) {
          res.setHeader('X-Think-Notice', THINK_NOTICE);
          locals.thinkIgnored = true;
        }
      } else {
        locals.thinkMode = 'optional';
      }
    }
    if (NATIVE_GENERATION.has(path) && model !== null && model === settings.pinnedModel && body.keep_alive === undefined) {
      body = { ...body, keep_alive: KEEP_FOREVER };
    }
    if (priority === 'background') {
      body = withPredictCap(path, body, deps.presets, settings.queue.maxPredictDefault, locals.thinkSupported !== false);
    }
    req.body = body;

    const gone = clientAbort(res);
    try {
      const slot = await deps.queue.acquire({ priority, model, path, signal: gone.signal });
      locals.queueWaitMs = slot.waitMs;
      locals.releaseSlot = slot.release;
      res.once('close', () => setTimeout(slot.release, SLOT_GRACE_MS).unref());
      next();
    } catch (error) {
      if (error instanceof QueueFullError) sendQueueError(res, error);
      else if (!gone.signal.aborted) throw error;
    }
  };
}

function teeResponse(res: Response, onChunk: (chunk: Buffer) => void): void {
  const write = res.write.bind(res) as (chunk: unknown, ...rest: unknown[]) => boolean;
  const end = res.end.bind(res) as (chunk?: unknown, ...rest: unknown[]) => Response;
  const toBuffer = (chunk: unknown): Buffer | null => (typeof chunk === 'string' ? Buffer.from(chunk) : chunk instanceof Uint8Array ? Buffer.from(chunk) : null);
  res.write = ((chunk: unknown, ...rest: unknown[]): boolean => {
    const buffer = toBuffer(chunk);
    if (buffer) onChunk(buffer);
    return write(chunk, ...rest);
  }) as typeof res.write;
  res.end = ((chunk?: unknown, ...rest: unknown[]): Response => {
    const buffer = toBuffer(chunk);
    if (buffer) onChunk(buffer);
    return end(chunk, ...rest);
  }) as typeof res.end;
}

/** Response cache for deterministic, non-agent requests. */
export function createCacheMiddleware(deps: HarnessMiddlewareDeps): RequestHandler {
  return (req, res, next) => {
    const path = requestPath(req);
    const settings = deps.settings().cache;
    if (!settings.enabled || req.method !== 'POST' || !CACHEABLE_PATHS.has(path) || !isPlainObject(req.body)) {
      next();
      return;
    }
    const resolved = withPreset(path, req.body, deps.presets);
    if (!isDeterministic(resolved)) {
      next();
      return;
    }
    const startedAt = Date.now();
    const key = cacheKey(path, resolved);
    const hit = deps.cache.get(key);
    if (hit) {
      deps.cache.hits++;
      res.status(hit.status).type(hit.contentType).setHeader('x-cache', 'HIT');
      for (const [name, value] of Object.entries(hit.headers)) res.setHeader(name, value);
      const stats = new StatsCollector(bodyFormat(hit.contentType));
      for (const chunk of hit.chunks) {
        stats.push(chunk.toString('utf8'));
        res.write(chunk);
      }
      res.end();
      deps.log.add({
        time: new Date().toISOString(), ip: clientIp(req), method: req.method, path, model: modelOf(req.body),
        status: hit.status, durationMs: Date.now() - startedAt, queueWaitMs: 0, cacheHit: true, ...stats.result(),
      });
      return;
    }
    deps.cache.misses++;
    res.setHeader('x-cache', 'MISS');
    const chunks: Buffer[] = [];
    let size = 0;
    let overflow = false;
    teeResponse(res, (chunk) => {
      size += chunk.length;
      if (size > settings.maxBytes) overflow = true;
      else if (!overflow) chunks.push(chunk);
    });
    res.once('finish', () => {
      if (overflow || res.statusCode !== 200) return;
      const contentType = String(res.getHeader('content-type') ?? 'application/json');
      // A stream that stopped early, or an error body, must not be served again.
      if (!isCompleteBody(contentType, chunks)) return;
      const headers: Record<string, string> = {};
      for (const name of REPLAYED_HEADERS) {
        const value = res.getHeader(name);
        if (value !== undefined) headers[name] = String(value);
      }
      deps.cache.set(key, { status: 200, contentType, headers, chunks });
    });
    next();
  };
}

