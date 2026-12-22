import { execFile, spawn, type ChildProcess } from 'node:child_process';
import type { TurboConfig } from '../config.js';
import { HttpError } from '../errors.js';
import { ollamaGet, ollamaPost } from '../ollama.js';
import { buildArgs, TURBO_HOST } from './args.js';
import { resolveOllamaModel } from './manifest.js';
import type { ProfileStore } from './profiles.js';

export type TurboState = 'stopped' | 'starting' | 'ready' | 'stopping' | 'crashed';

export interface TurboStatus {
  configured: boolean;
  state: TurboState;
  alias: string | null;
  pid: number | null;
  uptimeS: number | null;
  error: string | null;
  log: string[];
}

const LOG_LINES = 300;
const GRACEFUL_STOP_MS = 5000;
const HEALTH_POLL_MS = 500;
const CRASH_COOLDOWN_MS = 15_000;
const MS_PER_MINUTE = 60_000;
const IS_WINDOWS = process.platform === 'win32';

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** One llama-server at a time. It starts on the first request and stops when it is idle. */
export class TurboManager {
  private child: ChildProcess | null = null;
  private state: TurboState = 'stopped';
  private alias: string | null = null;
  private startedAt = 0;
  private lastError: string | null = null;
  private crashedAt = 0;
  private readonly logLines: string[] = [];
  private idleTimer: NodeJS.Timeout | null = null;
  private inFlight = 0;
  // Counts ensure() calls that are queued or running. A queued start is not visible in `state` yet.
  private pendingStarts = 0;
  // All starts and stops run one after the other, so two requests never start two servers.
  private chain: Promise<unknown> = Promise.resolve();
  private exitPromise: Promise<void> = Promise.resolve();

  constructor(
    private readonly config: TurboConfig,
    private readonly profiles: ProfileStore,
    private readonly ollamaUrl: string,
  ) {}

  get enabled(): boolean {
    return this.config.serverPath !== null;
  }

  get baseUrl(): string {
    return `http://${TURBO_HOST}:${this.config.port}`;
  }

  status(): TurboStatus {
    return {
      configured: this.enabled,
      state: this.state,
      alias: this.alias,
      pid: this.child?.pid ?? null,
      uptimeS: this.state === 'ready' ? Math.round((Date.now() - this.startedAt) / 1000) : null,
      error: this.lastError,
      log: [...this.logLines],
    };
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.chain.then(task, task);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** Makes sure the server runs the profile "alias". Concurrent callers wait for the same start. */
  ensure(alias: string, ignoreCooldown = false): Promise<void> {
    this.pendingStarts += 1;
    return this.serialize(async () => {
      if (this.state === 'ready' && this.alias === alias && this.child) return;
      if (this.child) await this.stopNow();
      await this.startNow(alias, ignoreCooldown);
    }).finally(() => {
      this.pendingStarts -= 1;
    });
  }

  /** Called before an Ollama model runs, so Ollama gets the VRAM back. */
  stopIfRunning(): Promise<void> {
    if (this.pendingStarts === 0 && (this.state === 'stopped' || this.state === 'crashed')) return Promise.resolve();
    // Queued behind any pending start, so it stops the server that start creates.
    return this.serialize(() => this.stopNow());
  }

  stop(): Promise<void> {
    return this.serialize(() => this.stopNow());
  }

  /** Marks a request as running, so the idle timer does not stop the server under it. */
  begin(): () => void {
    this.inFlight += 1;
    this.clearIdleTimer();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.inFlight -= 1;
      this.armIdleTimer();
    };
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private armIdleTimer(): void {
    this.clearIdleTimer();
    if (this.state !== 'ready' || this.inFlight > 0) return;
    this.idleTimer = setTimeout(() => {
      this.log(`Idle for ${this.config.idleMinutes} min. Stopping.`);
      void this.stop();
    }, this.config.idleMinutes * MS_PER_MINUTE);
    this.idleTimer.unref();
  }

  private log(line: string): void {
    this.logLines.push(line);
    if (this.logLines.length > LOG_LINES) this.logLines.shift();
  }

  private collect(stream: NodeJS.ReadableStream | null): void {
    let rest = '';
    stream?.on('data', (chunk: Buffer) => {
      const lines = (rest + chunk.toString('utf8')).split(/\r?\n/);
      rest = lines.pop() ?? '';
      for (const line of lines) if (line.trim()) this.log(line);
    });
  }

  private async unloadOllamaModels(): Promise<void> {
    const ps = await ollamaGet(this.ollamaUrl, '/api/ps');
    const models = Array.isArray(ps?.models) ? ps.models : [];
    await Promise.all(
      models.map((entry: unknown) => {
        const name = typeof entry === 'object' && entry !== null && 'name' in entry ? (entry as { name: unknown }).name : null;
        return typeof name === 'string' ? ollamaPost(this.ollamaUrl, '/api/generate', { model: name, keep_alive: 0 }) : null;
      }),
    );
  }

  private async startNow(alias: string, ignoreCooldown: boolean): Promise<void> {
    const serverPath = this.config.serverPath;
    if (serverPath === null) throw new HttpError(503, 'Turbo is off. Set LLAMACPP_SERVER_PATH in .env.');
    if (!ignoreCooldown && this.state === 'crashed' && Date.now() - this.crashedAt < CRASH_COOLDOWN_MS) {
      throw new HttpError(503, `Turbo crashed a moment ago: ${this.lastError ?? 'unknown error'}. Try again in a few seconds.`);
    }
    const profile = this.profiles.get(alias);
    if (!profile) throw new HttpError(404, `Turbo profile "${alias}" does not exist`);
    const resolved = await resolveOllamaModel(this.config.modelsDir, profile.ollamaModel);

    await this.unloadOllamaModels();
    this.logLines.length = 0;
    this.lastError = null;
    this.alias = alias;
    this.state = 'starting';
    const args = buildArgs({ alias, profile, ...resolved, port: this.config.port });
    this.log(`Starting: ${serverPath} ${args.join(' ')}`);

    const child = spawn(serverPath, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    this.startedAt = Date.now();
    this.collect(child.stdout);
    this.collect(child.stderr);
    let exited = false;
    let spawnError: string | null = null;
    this.exitPromise = new Promise<void>((resolve) => {
      child.once('exit', (code, signal) => {
        exited = true;
        const unexpected = this.state !== 'stopping';
        this.log(`Exited (code ${code ?? 'none'}, signal ${signal ?? 'none'})`);
        if (unexpected) {
          this.state = 'crashed';
          this.crashedAt = Date.now();
          this.lastError ??= `llama-server exited with code ${code ?? signal}`;
        } else {
          this.state = 'stopped';
        }
        this.child = null;
        this.clearIdleTimer();
        resolve();
      });
      // When spawn fails, Node emits 'error' and never 'exit'. Without this, the chain would wait forever.
      child.once('error', (error: NodeJS.ErrnoException) => {
        if (child.pid !== undefined) {
          this.log(`Process error: ${error.message}`);
          return;
        }
        exited = true;
        spawnError = error.code === 'ENOENT' ? `llama-server not found at ${serverPath}` : `Cannot start llama-server: ${error.message}`;
        this.lastError = spawnError;
        this.log(spawnError);
        this.state = 'crashed';
        this.crashedAt = Date.now();
        this.child = null;
        this.clearIdleTimer();
        resolve();
      });
    });

    const deadline = Date.now() + this.config.startTimeoutS * 1000;
    while (Date.now() < deadline) {
      if (spawnError !== null) throw new HttpError(500, spawnError);
      if (exited) throw new HttpError(500, `llama-server stopped while it started. ${this.lastError ?? ''} Last log: ${this.tail()}`);
      if (await this.healthy()) {
        this.state = 'ready';
        this.log('Ready.');
        this.armIdleTimer();
        return;
      }
      await sleep(HEALTH_POLL_MS);
    }
    this.lastError = `llama-server did not become ready in ${this.config.startTimeoutS} s`;
    await this.stopNow();
    throw new HttpError(504, this.lastError);
  }

  private tail(): string {
    return this.logLines.slice(-3).join(' | ');
  }

  private async healthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
      return response.ok;
    } catch {
      return false;
    }
  }

  private async stopNow(): Promise<void> {
    const child = this.child;
    this.clearIdleTimer();
    if (!child) {
      if (this.state !== 'crashed') this.state = 'stopped';
      return;
    }
    this.state = 'stopping';
    this.log('Stopping.');
    this.terminate(child, false);
    const forced = setTimeout(() => this.terminate(child, true), GRACEFUL_STOP_MS);
    try {
      await this.exitPromise;
    } finally {
      clearTimeout(forced);
    }
  }

  private terminate(child: ChildProcess, force: boolean): void {
    if (child.pid === undefined || child.exitCode !== null) return;
    if (IS_WINDOWS) {
      // taskkill also ends child processes of the server.
      execFile('taskkill', ['/pid', String(child.pid), '/T', ...(force ? ['/F'] : [])], { windowsHide: true }, () => undefined);
      if (force) child.kill();
    } else {
      child.kill(force ? 'SIGKILL' : 'SIGTERM');
    }
  }

  /** Last resort for process exit. It is synchronous, so it cannot wait for the graceful stop. */
  killNow(): void {
    this.child?.kill('SIGKILL');
  }
}
