import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import type { VoiceConfig } from '../config.js';
import { HttpError } from '../errors.js';
import { killTree } from './killTree.js';
import { SETUP_HINT } from './status.js';

const WHISPER_HOST = '127.0.0.1';
const START_TIMEOUT_MS = 90_000;
const HEALTH_POLL_MS = 400;
const GRACEFUL_STOP_MS = 4000;
const REQUEST_TIMEOUT_MS = 120_000;
const MS_PER_MINUTE = 60_000;
const LOG_LINES = 50;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Arguments of whisper-server. It listens on loopback only. -ng keeps it off the GPU. */
export function buildWhisperArgs(config: VoiceConfig, modelPath: string): string[] {
  const args = ['-m', modelPath, '--host', WHISPER_HOST, '--port', String(config.whisperPort), '-l', config.whisperLanguage];
  if (!config.whisperUseGpu) args.push('-ng');
  return args;
}

function transcriptOf(value: unknown): string {
  if (typeof value === 'object' && value !== null && 'text' in value && typeof value.text === 'string') return value.text.replace(/\s+/g, ' ').trim();
  throw new HttpError(502, 'whisper-server sent an answer that this server does not understand.');
}

/** One whisper-server on demand. It starts with the first request and stops when it is idle. */
export class WhisperManager {
  private child: ChildProcess | null = null;
  private ready = false;
  private starting: Promise<void> | null = null;
  private stopping: Promise<void> | null = null;
  private exited: Promise<void> = Promise.resolve();
  private inFlight = 0;
  private idleTimer: NodeJS.Timeout | null = null;
  private readonly logLines: string[] = [];

  constructor(private readonly config: VoiceConfig) {}

  private get baseUrl(): string {
    return `http://${WHISPER_HOST}:${this.config.whisperPort}`;
  }

  /** Sends 16 kHz mono WAV bytes to whisper-server and returns the text. */
  async transcribe(wav: Buffer, signal?: AbortSignal): Promise<string> {
    this.inFlight += 1;
    this.clearIdleTimer();
    try {
      await this.ensureRunning();
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav');
      form.append('response_format', 'json');
      form.append('temperature', '0.0');
      const guard = signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]) : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
      const response = await fetch(`${this.baseUrl}/inference`, { method: 'POST', body: form, signal: guard });
      if (!response.ok) throw new HttpError(502, `whisper-server answered ${response.status}. ${this.tail()}`);
      return transcriptOf(await response.json());
    } finally {
      this.inFlight -= 1;
      this.armIdleTimer();
    }
  }

  /** Starts the server if needed and restarts the idle timer. Voice mode calls it now and then to keep whisper warm. */
  async warm(): Promise<void> {
    this.inFlight += 1;
    try {
      await this.ensureRunning();
    } finally {
      this.inFlight -= 1;
      this.armIdleTimer();
    }
  }

  isRunning(): boolean {
    return this.child !== null;
  }

  /** Stops the server and waits until the process tree has ended. */
  stop(): Promise<void> {
    this.clearIdleTimer();
    const child = this.child;
    if (child === null) return this.stopping ?? Promise.resolve();
    // A request must not use a server that is going down.
    this.ready = false;
    if (this.stopping === null) {
      killTree(child, false);
      const forced = setTimeout(() => killTree(child, true), GRACEFUL_STOP_MS);
      this.stopping = this.exited.finally(() => {
        clearTimeout(forced);
        this.stopping = null;
      });
    }
    return this.stopping;
  }

  /** Last resort at process exit. It is synchronous, so no tree kill on Windows is awaited. */
  killNow(): void {
    if (this.child === null) return;
    killTree(this.child, true);
  }

  private ensureRunning(): Promise<void> {
    // A stop in progress ends first. Then the check runs again and a new start begins.
    if (this.stopping !== null) return this.stopping.then(() => this.ensureRunning());
    if (this.ready && this.child !== null) return Promise.resolve();
    // Concurrent requests wait for the same start.
    this.starting ??= this.start().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  private async start(): Promise<void> {
    const { whisperServerPath: program, whisperModelPath: model } = this.config;
    if (program === null || model === null) throw new HttpError(503, `Speech to text is not set up. ${SETUP_HINT}`);
    this.logLines.length = 0;
    const child = spawn(program, buildWhisperArgs(this.config, model), { shell: false, windowsHide: true, cwd: path.dirname(program), stdio: ['ignore', 'pipe', 'pipe'] });
    this.child = child;
    this.ready = false;
    let spawnError: string | null = null;
    this.exited = new Promise<void>((resolve) => {
      child.once('exit', (code, signal) => {
        this.log(`Exited (code ${code ?? 'none'}, signal ${signal ?? 'none'})`);
        this.child = null;
        this.ready = false;
        this.clearIdleTimer();
        resolve();
      });
      // When spawn fails, Node emits only 'error'.
      child.once('error', (error: NodeJS.ErrnoException) => {
        if (child.pid !== undefined) return;
        // The path stays in the server log. Clients get no file paths.
        this.log(error.code === 'ENOENT' ? `whisper-server not found at ${program}` : `Cannot start whisper-server: ${error.message}`);
        spawnError = error.code === 'ENOENT' ? `whisper-server not found. ${SETUP_HINT}` : 'Cannot start whisper-server.';
        this.child = null;
        resolve();
      });
    });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', (chunk: Buffer) => this.log(chunk.toString('utf8').trim()));
    }

    const deadline = Date.now() + START_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (spawnError !== null) throw new HttpError(500, spawnError);
      if (this.child !== child) throw new HttpError(500, `whisper-server stopped while it started. ${this.tail()}`);
      if (await this.healthy()) {
        this.ready = true;
        return;
      }
      await sleep(HEALTH_POLL_MS);
    }
    await this.stop();
    throw new HttpError(504, `whisper-server did not become ready in ${START_TIMEOUT_MS / 1000} s. ${this.tail()}`);
  }

  private async healthy(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
      if (!response.ok) return false;
      const body: unknown = await response.json();
      return typeof body === 'object' && body !== null && 'status' in body && body.status === 'ok';
    } catch {
      return false;
    }
  }

  private log(text: string): void {
    for (const line of text.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      this.logLines.push(line);
      if (this.logLines.length > LOG_LINES) this.logLines.shift();
    }
  }

  private tail(): string {
    return this.logLines.slice(-3).join(' | ');
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private armIdleTimer(): void {
    this.clearIdleTimer();
    if (this.child === null || this.inFlight > 0) return;
    this.idleTimer = setTimeout(() => void this.stop(), this.config.whisperIdleMinutes * MS_PER_MINUTE);
    this.idleTimer.unref();
  }
}
