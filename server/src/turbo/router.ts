import { Readable } from 'node:stream';
import type { Request, RequestHandler, Response } from 'express';
import { HttpError } from '../errors.js';
import { clientAbort, localsOf, releaseSlot, writeWithBackpressure } from '../harness/locals.js';
import { clientIp, createProxy, harnessLogFields, modelOf, requestPath, withPreset } from '../proxy.js';
import { isPlainObject, type JsonObject, type PresetStore } from '../presets.js';
import { EMPTY_STATS, extractStats, type RequestLog, type UsageStats } from '../requestLog.js';
import { routerListEntries } from '../harness/router.js';
import { aliasOf, isTurboModel } from './args.js';
import { decideRoute } from './route.js';
import { resolveOllamaModel } from './manifest.js';
import type { TurboManager } from './manager.js';
import type { ProfileStore } from './profiles.js';
import { nativeToOpenAi, openAiModelEntry, openAiToNative, SseToNdjson, showEntry, tagEntry, type NativeKind } from './translate.js';

const IGNORED_OPTIONS_NOTE = 'num_ctx and num_gpu are load-time settings of the turbo profile. They are ignored per request.';

export interface TurboRouterDeps {
  turbo: TurboManager;
  profiles: ProfileStore;
  presets: PresetStore;
  log: RequestLog;
  ollamaUrl: string;
  modelsDir: string;
  /** router/auto is listed only when it can answer: its "fast" tier is set. */
  routerReady?: () => boolean;
}

async function modelSize(modelsDir: string, ollamaModel: string): Promise<number> {
  try {
    return (await resolveOllamaModel(modelsDir, ollamaModel)).sizeBytes;
  } catch {
    return 0;
  }
}

async function turboInfos(deps: TurboRouterDeps): Promise<Array<{ alias: string; sizeBytes: number; contextLength: number }>> {
  return Promise.all(
    Object.entries(deps.profiles.all()).map(async ([alias, profile]) => ({
      alias,
      sizeBytes: await modelSize(deps.modelsDir, profile.ollamaModel),
      contextLength: profile.ctxSize,
    })),
  );
}

async function upstreamJson(url: string): Promise<JsonObject> {
  let response: globalThis.Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  } catch {
    throw new HttpError(502, `Ollama is not reachable at ${url}`);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !isPlainObject(data)) throw new HttpError(response.status === 200 ? 502 : response.status, 'Ollama sent an unexpected reply');
  return data;
}

/** The last NDJSON line holds the stats. A line that is not JSON gives empty stats. */
function lastStats(line: string): UsageStats {
  try {
    return extractStats(JSON.parse(line));
  } catch {
    return EMPTY_STATS;
  }
}

/** Turbo models translated for the native API: Ollama format in, Ollama format out. */
async function handleNative(deps: TurboRouterDeps, kind: NativeKind, req: Request, res: Response, body: JsonObject, model: string): Promise<void> {
  const startedAt = Date.now();
  const merged = withPreset(requestPath(req), body, deps.presets, localsOf(res).thinkSupported !== false);
  const openAiBody = nativeToOpenAi(kind, merged, model);
  const controller = clientAbort(res);
  let status = 500;
  let stats: UsageStats = EMPTY_STATS;
  try {
    const upstream = await fetch(`${deps.turbo.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(openAiBody),
      signal: controller.signal,
    });
    status = upstream.status;
    res.setHeader('X-Turbo-Notice', IGNORED_OPTIONS_NOTE);
    if (!upstream.ok) {
      const text = await upstream.text();
      res.status(status).json({ error: `llama-server: ${text.slice(0, 500)}` });
      return;
    }
    if (openAiBody.stream === true && upstream.body) {
      res.status(200).type('application/x-ndjson');
      res.flushHeaders();
      const translator = new SseToNdjson(kind, model);
      const decoder = new TextDecoder();
      let lastLine = '';
      const write = async (lines: string[]): Promise<boolean> => {
        for (const line of lines) {
          lastLine = line;
          if (!(await writeWithBackpressure(res, line))) return false;
        }
        return true;
      };
      let alive = true;
      for await (const chunk of Readable.fromWeb(upstream.body)) {
        alive = await write(translator.push(decoder.decode(chunk as Uint8Array, { stream: true })));
        if (!alive) break;
      }
      if (alive) await write(translator.end());
      res.end();
      stats = lastStats(lastLine);
    } else {
      const translated = openAiToNative(kind, (await upstream.json()) as JsonObject, model);
      stats = extractStats(translated);
      res.status(200).json(translated);
    }
  } catch (error) {
    if (controller.signal.aborted) status = 499;
    else if (res.headersSent) res.destroy();
    else res.status(502).json({ error: `Turbo server error: ${error instanceof Error ? error.message : String(error)}` });
  } finally {
    deps.log.add({
      time: new Date().toISOString(), ip: clientIp(req), method: req.method, path: requestPath(req), model,
      status, durationMs: Date.now() - startedAt, ...stats, ...harnessLogFields(res),
    });
    releaseSlot(res);
  }
}

/** Runs the request while the turbo server is held open (the idle timer cannot stop it). */
async function withTurboRunning(deps: TurboRouterDeps, res: Response, model: string): Promise<boolean> {
  clientAbort(res); // listens from now on, so a client that leaves during a cold start (up to 180 s) is noticed
  const release = deps.turbo.begin();
  res.once('close', release);
  try {
    await deps.turbo.ensure(aliasOf(model));
  } catch (error) {
    release();
    throw error;
  }
  if (res.destroyed) {
    releaseSlot(res);
    return false;
  }
  return true;
}

export function createTurboRouter(deps: TurboRouterDeps): RequestHandler {
  const forward = createProxy({ ollamaUrl: deps.turbo.baseUrl, presets: deps.presets, log: deps.log });
  return async (req, res, next) => {
    const path = requestPath(req);
    const body = isPlainObject(req.body) ? req.body : null;
    const model = modelOf(body);
    const route = decideRoute(req.method, path, model);

    if (route.kind === 'ollama') {
      if (route.stopTurbo) await deps.turbo.stopIfRunning();
      next();
    } else if (route.kind === 'listing') {
      await sendListing(deps, req, res, path);
    } else if (!isTurboModel(model) || body === null) {
      next();
    } else if (route.kind === 'show') {
      const alias = aliasOf(model);
      const info = (await turboInfos(deps)).find((item) => item.alias === alias);
      if (!info) throw new HttpError(404, `Turbo profile "${alias}" does not exist`);
      res.json(showEntry(info));
    } else if (route.kind === 'native') {
      if (!(await withTurboRunning(deps, res, model))) return;
      await handleNative(deps, route.native, req, res, body, model);
    } else if (route.kind === 'forward') {
      if (!(await withTurboRunning(deps, res, model))) return;
      if (path !== '/v1/embeddings') req.body = { ...body, cache_prompt: body.cache_prompt ?? true };
      await forward(req, res, next);
    } else {
      throw new HttpError(400, `${path} does not work with turbo models. Turbo models support chat, generate and /v1 chat, completions and embeddings.`);
    }
  };
}

async function sendListing(deps: TurboRouterDeps, req: Request, res: Response, path: string): Promise<void> {
  const infos = await turboInfos(deps);
  const upstream = await upstreamJson(`${deps.ollamaUrl}${req.originalUrl}`);
  const router = deps.routerReady?.() === false ? null : routerListEntries();
  if (path === '/api/tags') {
    const models = Array.isArray(upstream.models) ? upstream.models : [];
    res.json({ ...upstream, models: [...models, ...(router ? [router.tag] : []), ...infos.map((info) => tagEntry(info))] });
    return;
  }
  const data = Array.isArray(upstream.data) ? upstream.data : [];
  res.json({ ...upstream, data: [...data, ...(router ? [router.openAi] : []), ...infos.map((info) => openAiModelEntry(info.alias))] });
}
