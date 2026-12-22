import express, { Router, type Request, type RequestHandler } from 'express';
import { HttpError } from '../errors.js';
import { isPlainObject } from '../presets.js';
import { configToJson, McpValidationError, parseImport, validateMcpConfig } from './config.js';
import { maskConfig, restoreMasked } from './mask.js';
import type { McpManager } from './manager.js';
import { MCP_PRESETS } from './presets.js';
import type { McpConfig, McpServerConfig } from './types.js';

export interface McpAdminDeps {
  manager: McpManager;
  /** True when API_KEY is set. */
  authEnabled: boolean;
}

const BODY_LIMIT = '1mb';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** A request is from this PC only when the socket is loopback and no proxy forwarded it. */
const isLocalRequest = (req: Request): boolean => LOOPBACK.has(req.socket.remoteAddress ?? '') && req.headers['x-forwarded-for'] === undefined;

/** Reads show server names and commands, and changes start programs. Without an API key only this PC may use these routes. */
export const requireAdmin = (authEnabled: boolean): RequestHandler => (req, _res, next) => {
  if (req.method === 'OPTIONS' || authEnabled || isLocalRequest(req)) {
    next();
    return;
  }
  next(new HttpError(403, 'Set API_KEY in .env to use MCP servers from another device. They start programs on this PC.'));
};

async function guarded<T>(work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof McpValidationError) throw new HttpError(400, error.message);
    throw error;
  }
}

/** `previousName` of each server entry of `mcpServers`, in order. A client that renames a server sends it. */
function previousNames(body: unknown): Array<string | undefined> {
  const map = isPlainObject(body) && isPlainObject(body.mcpServers) ? body.mcpServers : {};
  const list = Object.values(map);
  return list.map((item) => (isPlainObject(item) && typeof item.previousName === 'string' ? item.previousName : undefined));
}

/** The stored server for a new one: by the old name, then by the same name, then by position when that stored server was renamed. */
function findOldServer(current: McpServerConfig[], next: McpServerConfig[], index: number, previousName: string | undefined): McpServerConfig | undefined {
  const byName = (name: string): McpServerConfig | undefined => current.find((server) => server.name === name);
  const named = (previousName !== undefined ? byName(previousName) : undefined) ?? byName(next[index]?.name ?? '');
  if (named) return named;
  const atIndex = current[index];
  return atIndex && !next.some((server) => server.name === atIndex.name) ? atIndex : undefined;
}

/** The config with secrets masked. A masked value that comes back keeps the stored one. */
const publicConfig = (config: McpConfig) => ({ ...configToJson(maskConfig(config)), presets: MCP_PRESETS });

export function createMcpRouter({ manager, authEnabled }: McpAdminDeps): Router {
  const router = Router();
  router.use('/mcp', express.json({ limit: BODY_LIMIT }), requireAdmin(authEnabled));

  router.get('/mcp', (_req, res) => {
    res.json(publicConfig(manager.config()));
  });

  router.put('/mcp', async (req, res) => {
    const config = await guarded(() => manager.update((current) => {
      const next = validateMcpConfig(req.body);
      const previous = previousNames(req.body);
      return { servers: next.servers.map((server, index) => restoreMasked(server, findOldServer(current.servers, next.servers, index, previous[index]))) };
    }));
    res.json(publicConfig(config));
  });

  // Accepts the text of a Claude Desktop file, or the parsed object. Same-name servers are replaced.
  router.post('/mcp/import', async (req, res) => {
    const input = isPlainObject(req.body) && typeof req.body.json === 'string' ? req.body.json : req.body;
    const imported = await guarded(() => parseImport(input));
    const config = await guarded(() => manager.importServers(imported));
    res.json({ imported: imported.map((server) => server.name), ...publicConfig(config) });
  });

  router.get('/mcp/status', (_req, res) => {
    res.json({ servers: manager.status() });
  });

  router.post('/mcp/:name/restart', (req, res) => {
    if (!manager.restart(req.params.name)) throw new HttpError(404, 'No such MCP server');
    res.status(202).json({ restarting: req.params.name });
  });

  return router;
}
