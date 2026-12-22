import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from '../atomicFile.js';
import { isPlainObject, type JsonObject } from '../presets.js';
import { serverSlug } from './toolNames.js';
import type { McpConfig, McpServerConfig } from './types.js';

export class McpValidationError extends Error {}

export const DEFAULT_CALL_TIMEOUT_S = 30;
const MAX_SERVERS = 50;
const MAX_ARGS = 100;
const MAX_ENV = 100;
const MAX_DISABLED_TOOLS = 500;
const MAX_TEXT = 4000;
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const FORBIDDEN_VALUE = /[\0\r\n]/;

function text(value: unknown, where: string, max = MAX_TEXT): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max || FORBIDDEN_VALUE.test(value)) {
    throw new McpValidationError(`${where} must be a non-empty single line text of at most ${max} characters`);
  }
  return value;
}

function record(value: unknown, where: string, keyPattern: RegExp): Record<string, string> {
  if (value === undefined) return {};
  if (!isPlainObject(value) || Object.keys(value).length > MAX_ENV) throw new McpValidationError(`${where} must be an object of at most ${MAX_ENV} text values`);
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!keyPattern.test(key)) throw new McpValidationError(`${where} has an invalid name "${key}"`);
    // A number or true in a pasted file is a common slip. The server needs text.
    if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') throw new McpValidationError(`${where}.${key} must be text`);
    const asText = String(item);
    if (FORBIDDEN_VALUE.test(asText)) throw new McpValidationError(`${where}.${key} must be a single line`);
    result[key] = asText;
  }
  return result;
}

function stringList(value: unknown, where: string, max: number, allowEmptyItems: boolean): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) throw new McpValidationError(`${where} must be a list of at most ${max} items`);
  return value.map((item, index) => {
    if (typeof item !== 'string' || item.length > MAX_TEXT || item.includes('\0') || (!allowEmptyItems && item === '')) {
      throw new McpValidationError(`${where}[${index}] must be text`);
    }
    return item;
  });
}

function httpUrl(value: unknown, where: string): string {
  const raw = text(value, where, 2000);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new McpValidationError(`${where} is not a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new McpValidationError(`${where} must start with http:// or https://`);
  return raw;
}

/** One server in the Claude Desktop shape: `command` + `args` + `env` for stdio, `url` + `headers` for http. */
function parseServer(name: string, raw: unknown): McpServerConfig {
  const where = `Server "${name}"`;
  if (!NAME_PATTERN.test(name)) throw new McpValidationError(`${where}: the name must start with a letter or digit and use only letters, digits, space, ".", "_" and "-" (max 64)`);
  if (!isPlainObject(raw)) throw new McpValidationError(`${where} must be an object`);
  const hasCommand = raw.command !== undefined;
  const hasUrl = raw.url !== undefined;
  if (hasCommand === hasUrl) throw new McpValidationError(`${where} needs either "command" (stdio) or "url" (http), not both`);
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') throw new McpValidationError(`${where}: "enabled" must be true or false`);
  let timeoutS: number | null = null;
  if (raw.timeoutS !== undefined) {
    if (typeof raw.timeoutS !== 'number' || !Number.isInteger(raw.timeoutS) || raw.timeoutS < 1 || raw.timeoutS > 600) throw new McpValidationError(`${where}: "timeoutS" must be an integer from 1 to 600`);
    timeoutS = raw.timeoutS;
  }
  const common = {
    name,
    enabled: raw.enabled !== false,
    disabledTools: [...new Set(stringList(raw.disabledTools, `${where}: "disabledTools"`, MAX_DISABLED_TOOLS, false))],
    timeoutS,
  };
  if (hasCommand) {
    return {
      ...common,
      transport: {
        kind: 'stdio',
        command: text(raw.command, `${where}: "command"`),
        args: stringList(raw.args, `${where}: "args"`, MAX_ARGS, true),
        env: record(raw.env, `${where}: "env"`, ENV_NAME),
        cwd: raw.cwd === undefined ? null : text(raw.cwd, `${where}: "cwd"`),
      },
    };
  }
  return { ...common, transport: { kind: 'http', url: httpUrl(raw.url, `${where}: "url"`), headers: record(raw.headers, `${where}: "headers"`, HEADER_NAME) } };
}

function checkUnique(servers: McpServerConfig[]): void {
  if (servers.length > MAX_SERVERS) throw new McpValidationError(`At most ${MAX_SERVERS} servers are allowed`);
  const slugs = new Map<string, string>();
  for (const server of servers) {
    const slug = serverSlug(server.name);
    const other = slugs.get(slug);
    if (other !== undefined) throw new McpValidationError(`Servers "${other}" and "${server.name}" give the same tool prefix "${slug}". Rename one.`);
    slugs.set(slug, server.name);
  }
}

function parseServerMap(map: unknown, where: string): McpServerConfig[] {
  if (!isPlainObject(map)) throw new McpValidationError(`${where} must be an object of servers`);
  return Object.entries(map).map(([name, raw]) => parseServer(name, raw));
}

/** `{ "mcpServers": { ... } }`, the file of Claude Desktop and of this server. */
export function validateMcpConfig(input: unknown): McpConfig {
  if (!isPlainObject(input)) throw new McpValidationError('The config must be a JSON object');
  const servers = parseServerMap(input.mcpServers ?? {}, '"mcpServers"');
  checkUnique(servers);
  return { servers };
}

/** The same shape for the file and for the API. The order of the servers stays. */
export function configToJson(config: McpConfig): JsonObject {
  const entries = config.servers.map((server): [string, JsonObject] => {
    const { transport } = server;
    const base: JsonObject = transport.kind === 'stdio'
      ? { command: transport.command, args: transport.args, env: transport.env, ...(transport.cwd !== null && { cwd: transport.cwd }) }
      : { url: transport.url, headers: transport.headers };
    return [server.name, {
      ...base, enabled: server.enabled,
      ...(server.disabledTools.length > 0 && { disabledTools: server.disabledTools }),
      ...(server.timeoutS !== null && { timeoutS: server.timeoutS }),
    }];
  });
  return { mcpServers: Object.fromEntries(entries) };
}

/** Reads pasted text or a parsed object. It takes a full Claude Desktop file or only the inner server map. */
export function parseImport(input: unknown): McpServerConfig[] {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch (error) {
      throw new McpValidationError(`This is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!isPlainObject(value)) throw new McpValidationError('Paste a JSON object like {"mcpServers": {...}}');
  const servers = parseServerMap(value.mcpServers ?? value, value.mcpServers === undefined ? 'The JSON' : '"mcpServers"');
  if (servers.length === 0) throw new McpValidationError('No server found in this JSON');
  checkUnique(servers);
  return servers;
}

/** A name that is in both lists takes the imported entry. The other servers stay. */
export function mergeServers(current: McpServerConfig[], imported: McpServerConfig[]): McpConfig {
  const replaced = new Set(imported.map((server) => server.name));
  const servers = [...current.filter((server) => !replaced.has(server.name)), ...imported];
  checkUnique(servers);
  return { servers };
}

/** DATA_DIR/mcp.json. Reads at startup. Writes are atomic and validated. */
export class McpStore {
  private config: McpConfig = { servers: [] };
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    if (!existsSync(filePath)) return;
    try {
      this.config = validateMcpConfig(JSON.parse(readFileSync(filePath, 'utf8')));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Cannot read ${filePath}: ${reason}`, { cause: error });
    }
  }

  get(): McpConfig {
    return this.config;
  }

  /** `build` gets the current config, so two updates in a row never lose one. */
  update(build: (current: McpConfig) => McpConfig): Promise<McpConfig> {
    const run = async (): Promise<McpConfig> => {
      const next = build(this.config);
      checkUnique(next.servers);
      await writeFileAtomic(this.filePath, JSON.stringify(configToJson(next), null, 2));
      this.config = next;
      return next;
    };
    const result = this.writeQueue.then(run);
    this.writeQueue = result.then(() => undefined, () => undefined);
    return result;
  }
}
