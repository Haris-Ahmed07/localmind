import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { isPlainObject, type JsonObject } from '../presets.js';
import { killProcessTree } from './processTree.js';
import type { McpCallResult, McpConnector, McpContentBlock, McpHooks, McpServerConfig, McpSession, McpToolInfo } from './types.js';

const CLIENT_INFO = { name: 'localmind', version: '1.0.0' };
const CONNECT_TIMEOUT_MS = 30_000;

// npx, uvx and most servers need more than the SDK default on Windows: PATHEXT for .cmd shims, the system folders for npm and Python.
const WINDOWS_EXTRA_ENV = ['COMSPEC', 'PATHEXT', 'WINDIR', 'PROGRAMDATA', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'ALLUSERSPROFILE', 'USERDOMAIN', 'COMPUTERNAME', 'NUMBER_OF_PROCESSORS'];

function inheritedEnv(): Record<string, string> {
  const env = getDefaultEnvironment();
  if (process.platform !== 'win32') return env;
  for (const key of WINDOWS_EXTRA_ENV) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

function toBlock(raw: unknown): McpContentBlock {
  if (!isPlainObject(raw) || typeof raw.type !== 'string') return { type: 'unknown' };
  const text = typeof raw.text === 'string' ? raw.text : undefined;
  const resource = isPlainObject(raw.resource) ? raw.resource : null;
  const resourceText = resource && typeof resource.text === 'string' ? resource.text : undefined;
  const uri = typeof raw.uri === 'string' ? raw.uri : resource && typeof resource.uri === 'string' ? resource.uri : undefined;
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : undefined;
  return { type: raw.type, ...((text ?? resourceText) !== undefined && { text: text ?? resourceText }), ...(mimeType && { mimeType }), ...(uri && { uri }) };
}

function toToolInfo(raw: { name: string; description?: string; inputSchema: unknown }): McpToolInfo {
  return { name: raw.name, description: raw.description ?? '', inputSchema: isPlainObject(raw.inputSchema) ? raw.inputSchema : { type: 'object', properties: {} } };
}

/** Set from the client close event. A finished child has no tree to kill, and its pid may belong to another program now. */
interface ChildState {
  exited: boolean;
}

class SdkSession implements McpSession {
  constructor(
    private readonly client: Client,
    private readonly transport: Transport & { pid?: number | null },
    private readonly child: ChildState,
  ) {}

  async listTools(signal: AbortSignal): Promise<McpToolInfo[]> {
    const tools: McpToolInfo[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.client.listTools(cursor ? { cursor } : undefined, { signal });
      tools.push(...page.tools.map(toToolInfo));
      cursor = page.nextCursor;
    } while (cursor);
    return tools;
  }

  async callTool(name: string, args: JsonObject, signal: AbortSignal): Promise<McpCallResult> {
    const result = await this.client.callTool({ name, arguments: args }, undefined, { signal });
    return {
      content: Array.isArray(result.content) ? result.content.map(toBlock) : [],
      ...(result.structuredContent !== undefined && { structuredContent: result.structuredContent }),
      isError: result.isError === true,
    };
  }

  pid(): number | null {
    return this.child.exited ? null : (this.transport.pid ?? null);
  }

  async close(): Promise<void> {
    const pid = this.pid();
    // The tree goes first. After a graceful close the child tree is already detached from its parent.
    if (pid !== null) await killProcessTree(pid);
    await this.client.close().catch(() => undefined);
  }
}

function stdioTransport(config: McpServerConfig & { transport: { kind: 'stdio' } }, hooks: McpHooks): StdioClientTransport {
  const { transport } = config;
  // The SDK starts the command with cross-spawn. It finds `npx.cmd` through PATHEXT on Windows and quotes args with spaces.
  const stdio = new StdioClientTransport({
    command: transport.command,
    args: transport.args,
    env: { ...inheritedEnv(), ...transport.env },
    ...(transport.cwd !== null && { cwd: transport.cwd }),
    stderr: 'pipe',
  });
  stdio.stderr?.on('data', (chunk: Buffer) => hooks.onStderr(chunk.toString('utf8')));
  return stdio;
}

async function openClient(transport: Transport, hooks: McpHooks, signal: AbortSignal): Promise<SdkSession> {
  const client = new Client(CLIENT_INFO);
  const child: ChildState = { exited: false };
  client.onclose = () => {
    child.exited = true;
    hooks.onClose(null);
  };
  client.onerror = (error) => hooks.onStderr(`[client] ${error.message}\n`);
  try {
    await client.connect(transport, { signal, timeout: CONNECT_TIMEOUT_MS });
  } catch (error) {
    const pid = (transport as { pid?: number | null }).pid;
    if (pid && !child.exited) await killProcessTree(pid);
    await client.close().catch(() => undefined);
    throw error;
  }
  return new SdkSession(client, transport, child);
}

async function connectHttp(config: McpServerConfig & { transport: { kind: 'http' } }, hooks: McpHooks, signal: AbortSignal): Promise<SdkSession> {
  const url = new URL(config.transport.url);
  const requestInit = { headers: config.transport.headers };
  try {
    return await openClient(new StreamableHTTPClientTransport(url, { requestInit }), hooks, signal);
  } catch (streamableError) {
    if (signal.aborted) throw streamableError;
    // Older servers speak SSE only.
    try {
      return await openClient(new SSEClientTransport(url, { requestInit }), hooks, signal);
    } catch {
      throw streamableError;
    }
  }
}

/** The real connector. The manager takes another one in tests. */
export const connectWithSdk: McpConnector = async (config, hooks, signal) => {
  const { transport } = config;
  if (transport.kind === 'http') return connectHttp({ ...config, transport }, hooks, signal);
  return openClient(stdioTransport({ ...config, transport }, hooks), hooks, signal);
};
