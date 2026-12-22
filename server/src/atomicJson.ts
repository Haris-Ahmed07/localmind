import { readFileSync } from 'node:fs';
import { writeFileAtomic } from './atomicFile.js';

/** Reads a JSON file once, then writes it atomically. Writes run one after another. */
export class AtomicJson {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  read(): unknown {
    try {
      return JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new Error(`Cannot read ${this.filePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }

  write(data: unknown): Promise<void> {
    const content = JSON.stringify(data);
    const run = (): Promise<void> => writeFileAtomic(this.filePath, content);
    this.queue = this.queue.then(run, run);
    return this.queue;
  }
}
