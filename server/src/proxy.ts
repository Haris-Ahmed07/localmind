import { Readable } from 'node:stream';
import type { Request, RequestHandler, Response } from 'express';
import { applyPresetForPath, isPlainObject, type JsonObject, type PresetStore } from './presets.js';
import { clientAbort, localsOf, releaseSlot, writeWithBackpressure } from './harness/locals.js';
import { forceThink } from './harness/thinkGate.js';
import { bodyFormat, EMPTY_STATS, StatsCollector, type LogEntry, type RequestLog, type UsageStats } from './requestLog.js';

// Only these request headers go upstream. The client API key must not reach Ollama.
const FORWARDED_REQUEST_HEADERS = ['content-type', 'accept', 'user-agent'];
const SKIPPED_RESPONSE_HEADERS = new Set(['content-length', 'content-encoding', 'transfer-encoding', 'connection', 'keep-alive']);
const METHODS_WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Read only calls that the dashboard polls. They would flood the log.
const UNLOGGED_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const STATUS_CLIENT_CLOSED = 499;
const STATUS_BAD_GATEWAY = 502;

export interface ProxyDeps {
  ollamaUrl: string;
  presets: PresetStore;
  log: RequestLog;
}

/** Queue wait, tools and the think notice for the request log. */
export function harnessLogFields(res: Response): Pick<LogEntry, 'queueWaitMs' | 'thinkIgnored' | 'tools' | 'routed'> {
  const { queueWaitMs, thinkIgnored, tools, routedFrom } = localsOf(res);
  return {
    ...(routedFrom !== undefined && { routed: true }),
    ...(queueWaitMs !== undefined && { queueWaitMs }),
    ...(thinkIgnored && { thinkIgnored }),
    ...(tools && tools.length > 0 && { tools }),
  };
}

export function clientIp(req: Request): string {
  return (req.socket.remoteAddress ?? 'unknown').replace(/^::ffff:/, '');
}

export function requestPath(req: Request): string {
  const path = req.originalUrl.split('?')[0] ?? '/';
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

export function modelOf(body: unknown): string | null {
  if (!isPlainObject(body)) return null;
  const name = body.model ?? body.name;
  return typeof name === 'string' ? name : null;
}

function upstreamHeaders(req: Request): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.get(name);
    if (value) headers.set(name, value);
  }
  return headers;
}

export function withPreset(path: string, body: JsonObject, presets: PresetStore, thinkAllowed = true): JsonObject {
  const preset = presets.resolve(modelOf(body));
  return preset ? applyPresetForPath(path, body, preset, thinkAllowed) : body;
}

function copyResponseHeaders(upstream: globalThis.Response, res: Response): void {
  upstream.headers.forEach((value, name) => {
    if (!SKIPPED_RESPONSE_HEADERS.has(name)) res.setHeader(name, value);
  });
}

/** Ollama names the /v1 reasoning field "reasoning". OpenAI clients read "reasoning_content". */
function renameReasoningKey(text: string): string {
  return text.replaceAll('"reasoning":', '"reasoning_content":');
}

async function relayBody(upstream: globalThis.Response, res: Response, renameReasoning: boolean): Promise<UsageStats> {
  const collector = new StatsCollector(bodyFormat(upstream.headers.get('content-type')));
  if (!upstream.body) return EMPTY_STATS;
  const decoder = new TextDecoder();
  // The key is renamed per whole line, so a key split across two chunks is still found.
  let pending = '';
  for await (const chunk of Readable.fromWeb(upstream.body)) {
    const bytes = chunk as Uint8Array;
    const text = decoder.decode(bytes, { stream: true });
    collector.push(text);
    if (!renameReasoning) {
      if (!(await writeWithBackpressure(res, bytes))) break;
      continue;
    }
    pending += text;
    const cut = pending.lastIndexOf('\n') + 1;
    const ready = pending.slice(0, cut);
    pending = pending.slice(cut);
    if (ready !== '' && !(await writeWithBackpressure(res, renameReasoningKey(ready)))) return collector.result();
  }
  if (pending !== '') await writeWithBackpressure(res, renameReasoningKey(pending));
  return collector.result();
}

export function createProxy({ ollamaUrl, presets, log }: ProxyDeps): RequestHandler {
  return async (req, res) => {
    const startedAt = Date.now();
    const path = requestPath(req);
    const controller = clientAbort(res);

    const parsedBody: unknown = req.body;
    const presetBody = isPlainObject(parsedBody) ? withPreset(path, parsedBody, presets, localsOf(res).thinkSupported !== false) : null;
    // A preset must not switch thinking off again for a model that always thinks.
    const jsonBody = presetBody && localsOf(res).thinkMode === 'always' ? forceThink(path, presetBody).body : presetBody;
    const model = modelOf(jsonBody);
    let status = STATUS_BAD_GATEWAY;
    let stats = EMPTY_STATS;

    try {
      const hasBody = METHODS_WITH_BODY.has(req.method);
      const init: RequestInit & { duplex?: 'half' } = {
        method: req.method,
        headers: upstreamHeaders(req),
        signal: controller.signal,
      };
      if (jsonBody) init.body = JSON.stringify(jsonBody);
      else if (hasBody && parsedBody !== undefined) init.body = JSON.stringify(parsedBody); // a parsed JSON array or value
      else if (hasBody) {
        init.body = Readable.toWeb(req) as unknown as RequestInit['body'];
        init.duplex = 'half';
      }
      const upstream = await fetch(`${ollamaUrl}${req.originalUrl}`, init);
      status = upstream.status;
      res.status(status);
      copyResponseHeaders(upstream, res);
      res.flushHeaders();
      stats = await relayBody(upstream, res, localsOf(res).thinkMode === 'always' && path.startsWith('/v1/'));
      res.end();
    } catch (error) {
      if (controller.signal.aborted) {
        status = STATUS_CLIENT_CLOSED;
      } else if (res.headersSent) {
        res.destroy();
      } else {
        const reason = error instanceof Error && error.cause instanceof Error ? error.cause.message : 'unreachable';
        res.status(STATUS_BAD_GATEWAY).json({ error: `Ollama is not reachable at ${ollamaUrl} (${reason})` });
      }
    } finally {
      // The upstream request has ended or is aborted here, so the next queued request may start.
      releaseSlot(res);
      if (!UNLOGGED_METHODS.has(req.method)) {
        log.add({
          time: new Date().toISOString(),
          ip: clientIp(req),
          method: req.method,
          path,
          model,
          status,
          durationMs: Date.now() - startedAt,
          ...stats,
          ...harnessLogFields(res),
        });
      }
    }
  };
}
