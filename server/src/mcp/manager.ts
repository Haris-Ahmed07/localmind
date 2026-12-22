import type { Tool } from '../agent/tools/types.js';
import { callTimeoutMs, createMcpTool } from './adapter.js';
import { McpStore, mergeServers } from './config.js';
import { connectWithSdk } from './connector.js';
import { scrubSecrets } from './mask.js';
import { killProcessTreeSync } from './processTree.js';
import { exposedToolName } from './toolNames.js';
import type { McpConfig, McpConnector, McpServerConfig, McpSession, McpState, McpToolInfo } from './types.js';

const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 60_000;
/** After this many failed tries in a row the manager stops. Restart or a config change tries again. */
export const MAX_ATTEMPTS = 6;
const STDERR_TAIL_LINES = 40;
const STDERR_LINE_CHARS = 500;
const LIST_TIMEOUT_MS = 30_000;
const STOP_TIMEOUT_MS = 5000;

export interface McpToolStatus {
  name: string;
  exposedName: string;
  description: string;
  enabled: boolean;
}

export interface McpServerStatus {
  name: string;
  enabled: boolean;
  state: McpState;
  tools: McpToolStatus[];
  error: string | null;
  stderrTail: string[];
}

interface Runtime {
  config: McpServerConfig;
  state: McpState;
  session: McpSession | null;
  tools: Array<McpToolInfo & { exposedName: string }>;
  error: string | null;
  stderr: string[];
  /** The last stderr text that has no line break yet. */
  stderrPartial: string;
  attempts: number;
  retryTimer: NodeJS.Timeout | null;
  /** Ends the pending connect of this run. */
  abort: AbortController;
  /** Changes with each connect, so events of an old session are ignored. */
  run: number;
}

const sameConnection = (a: McpServerConfig, b: McpServerConfig): boolean =>
  a.enabled === b.enabled && a.timeoutS === b.timeoutS && JSON.stringify(a.transport) === JSON.stringify(b.transport);

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Keeps one connection per enabled MCP server. It connects, lists tools, reconnects with backoff and stops child processes. */
export class McpManager {
  private readonly servers = new Map<string, Runtime>();
  private stopped = false;

  constructor(
    private readonly store: McpStore,
    private readonly connect: McpConnector = connectWithSdk,
    private readonly backoffStartMs = BACKOFF_START_MS,
  ) {}

  /** Connects every enabled server. The server start does not wait for it. */
  start(): void {
    this.stopped = false;
    this.reconcile(this.store.get());
  }

  config(): McpConfig {
    return this.store.get();
  }

  async update(build: (current: McpConfig) => McpConfig): Promise<McpConfig> {
    const next = await this.store.update(build);
    this.reconcile(next);
    return next;
  }

  async importServers(imported: McpServerConfig[]): Promise<McpConfig> {
    return this.update((current) => mergeServers(current.servers, imported));
  }

  restart(name: string): boolean {
    const runtime = this.servers.get(name);
    if (!runtime) return false;
    this.begin(runtime.config);
    return true;
  }

  status(): McpServerStatus[] {
    return this.store.get().servers.map((server) => {
      const runtime = this.servers.get(server.name);
      const disabled = new Set(server.disabledTools);
      return {
        name: server.name,
        enabled: server.enabled,
        state: runtime?.state ?? 'disabled',
        tools: (runtime?.tools ?? []).map((tool) => ({ name: tool.name, exposedName: tool.exposedName, description: tool.description, enabled: !disabled.has(tool.name) })),
        error: runtime?.error ? scrubSecrets(runtime.error, server) : null,
        stderrTail: (runtime?.stderr ?? []).map((line) => scrubSecrets(line, server)),
      };
    });
  }

  /** Agent tools for these exposed names. Only connected servers and tools that are on. */
  resolve(requested: readonly string[]): Tool[] {
    const wanted = new Set(requested);
    return [...this.servers.values()].flatMap((runtime) => {
      if (runtime.state !== 'connected' || !runtime.config.enabled) return [];
      const disabled = new Set(runtime.config.disabledTools);
      return runtime.tools.filter((tool) => wanted.has(tool.exposedName) && !disabled.has(tool.name)).map((tool) =>
        createMcpTool({
          exposedName: tool.exposedName, serverName: runtime.config.name, tool,
          timeoutMs: callTimeoutMs(runtime.config.timeoutS), session: () => runtime.session,
        }));
    });
  }

  /** Ends all connections and child processes. */
  async stop(): Promise<void> {
    this.stopped = true;
    const closing = [...this.servers.values()].map((runtime) => this.teardown(runtime));
    await Promise.race([Promise.allSettled(closing), new Promise((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS).unref())]);
    this.servers.clear();
  }

  /** Last resort for the process "exit" event. It blocks, so it kills the process trees only. */
  killNow(): void {
    for (const runtime of this.servers.values()) {
      const pid = runtime.session?.pid();
      if (pid) killProcessTreeSync(pid);
    }
  }

  private reconcile(config: McpConfig): void {
    if (this.stopped) return;
    const wanted = new Map(config.servers.map((server) => [server.name, server]));
    for (const [name, runtime] of this.servers) {
      if (!wanted.has(name)) {
        void this.teardown(runtime);
        this.servers.delete(name);
      }
    }
    for (const server of config.servers) {
      const runtime = this.servers.get(server.name);
      if (runtime && sameConnection(runtime.config, server)) {
        // Only the tool switches changed. The connection stays.
        runtime.config = server;
        continue;
      }
      this.begin(server);
    }
  }

  private runtimeFor(config: McpServerConfig): Runtime {
    const existing = this.servers.get(config.name);
    if (existing) {
      existing.config = config;
      return existing;
    }
    const runtime: Runtime = { config, state: 'disabled', session: null, tools: [], error: null, stderr: [], stderrPartial: '', attempts: 0, retryTimer: null, abort: new AbortController(), run: 0 };
    this.servers.set(config.name, runtime);
    return runtime;
  }

  /** Starts a fresh connect for a server. A running one is closed first. */
  private begin(config: McpServerConfig): void {
    const runtime = this.runtimeFor(config);
    runtime.run += 1;
    const run = runtime.run;
    runtime.attempts = 0;
    void this.teardown(runtime).then(() => {
      if (runtime.run !== run || this.stopped) return;
      runtime.tools = [];
      runtime.error = null;
      runtime.stderr = [];
      runtime.stderrPartial = '';
      if (!config.enabled) {
        runtime.state = 'disabled';
        return;
      }
      void this.attempt(runtime, run);
    });
  }

  private async teardown(runtime: Runtime): Promise<void> {
    if (runtime.retryTimer) clearTimeout(runtime.retryTimer);
    runtime.retryTimer = null;
    runtime.abort.abort();
    runtime.abort = new AbortController();
    const session = runtime.session;
    runtime.session = null;
    runtime.state = 'disabled';
    await session?.close().catch(() => undefined);
  }

  private async attempt(runtime: Runtime, run: number): Promise<void> {
    const { config } = runtime;
    runtime.state = 'connecting';
    const signal = runtime.abort.signal;
    let session: McpSession | null = null;
    try {
      session = await this.connect(config, {
        onStderr: (text) => this.addStderr(runtime, run, text),
        onClose: (reason) => this.handleClose(runtime, run, reason),
      }, signal);
      const tools = await session.listTools(AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]));
      if (runtime.run !== run || this.stopped) {
        await session.close().catch(() => undefined);
        return;
      }
      const taken = new Set<string>([...this.servers.values()].filter((other) => other !== runtime).flatMap((other) => other.tools.map((tool) => tool.exposedName)));
      runtime.tools = tools.map((tool) => {
        const exposedName = exposedToolName(config.name, tool.name, taken);
        taken.add(exposedName);
        return { ...tool, exposedName };
      });
      runtime.session = session;
      runtime.state = 'connected';
      runtime.error = null;
      runtime.attempts = 0;
      console.log(`MCP server "${config.name}" connected (${tools.length} tools)`);
    } catch (error) {
      await session?.close().catch(() => undefined);
      if (runtime.run !== run || this.stopped) return;
      this.fail(runtime, run, reasonOf(error));
    }
  }

  private handleClose(runtime: Runtime, run: number, reason: string | null): void {
    if (runtime.run !== run || this.stopped || runtime.state !== 'connected') return;
    const session = runtime.session;
    runtime.session = null;
    void session?.close().catch(() => undefined);
    this.fail(runtime, run, reason ?? 'The connection closed');
  }

  private fail(runtime: Runtime, run: number, reason: string): void {
    runtime.error = reason;
    runtime.state = 'error';
    runtime.attempts += 1;
    console.warn(`MCP server "${runtime.config.name}" failed (try ${runtime.attempts} of ${MAX_ATTEMPTS})`);
    if (runtime.attempts >= MAX_ATTEMPTS) return;
    const delay = Math.min(this.backoffStartMs * 2 ** (runtime.attempts - 1), BACKOFF_MAX_MS);
    runtime.retryTimer = setTimeout(() => {
      runtime.retryTimer = null;
      if (runtime.run === run && !this.stopped) void this.attempt(runtime, run);
    }, delay);
    runtime.retryTimer.unref();
  }

  private addStderr(runtime: Runtime, run: number, text: string): void {
    if (runtime.run !== run) return;
    const lines = (runtime.stderrPartial + text).split(/\r?\n/);
    runtime.stderrPartial = (lines.pop() ?? '').slice(0, STDERR_LINE_CHARS);
    runtime.stderr = [...runtime.stderr, ...lines.filter((line) => line !== '').map((line) => line.slice(0, STDERR_LINE_CHARS))].slice(-STDERR_TAIL_LINES);
  }
}
