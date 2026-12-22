import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { VoiceConfig } from '../config.js';
import { HttpError } from '../errors.js';
import { SETUP_HINT } from './status.js';

const SPEAK_TIMEOUT_MS = 60_000;
const MAX_CONCURRENT = 2;
const OUTPUT_LIMIT_BYTES = 64 * 1024;

/** Piper reads one line per utterance. Line breaks inside a text would split it into pieces. */
export function cleanSpeakText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Arguments of piper. The text goes to stdin, never to the command line. */
export function buildPiperArgs(voicePath: string, outputFile: string): string[] {
  return ['--model', voicePath, '--output_file', outputFile];
}

/** Runs piper once per request: execFile without a shell, text on stdin, a WAV file as output. */
export class PiperRunner {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(private readonly config: VoiceConfig) {}

  async speak(text: string, signal?: AbortSignal): Promise<Buffer> {
    const { piperPath: program, piperVoicePath: voice } = this.config;
    if (program === null || voice === null) throw new HttpError(503, `Text to speech is not set up. ${SETUP_HINT}`);
    await this.acquire(signal);
    let dir: string | null = null;
    try {
      dir = await mkdtemp(path.join(os.tmpdir(), 'ai-server-piper-'));
      const output = path.join(dir, 'speech.wav');
      await this.run(program, buildPiperArgs(voice, output), text, signal);
      return await readFile(output);
    } finally {
      // Free the slot first. Cleanup of the temp dir must not delay or fail the next request.
      this.release();
      if (dir !== null) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
    }
  }

  private run(program: string, args: string[], text: string, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = execFile(program, args, { windowsHide: true, cwd: path.dirname(program), timeout: SPEAK_TIMEOUT_MS, maxBuffer: OUTPUT_LIMIT_BYTES, signal }, (error, _stdout, stderr) => {
        if (error === null) {
          resolve();
          return;
        }
        if (signal?.aborted) reject(error);
        else reject(new HttpError(500, `piper failed: ${(stderr.trim().split(/\r?\n/).at(-1) ?? error.message).slice(0, 300)}`));
      });
      // A closed pipe (piper ended early) is reported by the callback above.
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(`${text}\n`);
    });
  }

  private acquire(signal?: AbortSignal): Promise<void> {
    if (this.active < MAX_CONCURRENT) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const onAbort = (): void => {
        const index = this.waiting.indexOf(grant);
        if (index !== -1) this.waiting.splice(index, 1);
        reject(signal?.reason instanceof Error ? signal.reason : new Error('Aborted'));
      };
      const grant = (): void => {
        signal?.removeEventListener('abort', onAbort);
        this.active += 1;
        resolve();
      };
      this.waiting.push(grant);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private release(): void {
    this.active -= 1;
    this.waiting.shift()?.();
  }
}
