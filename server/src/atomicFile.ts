import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';

const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_ATTEMPTS = 5;
const RENAME_FIRST_DELAY_MS = 50;

// One queue per target path, so two writes to the same file never overlap.
const queues = new Map<string, Promise<void>>();

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryable(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && RENAME_RETRY_CODES.has(String((error as { code: unknown }).code));
}

// On Windows an antivirus or indexer can lock the file for a moment. A short backoff (50 to 800 ms) usually clears it.
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= RENAME_ATTEMPTS || !isRetryable(error)) throw error;
      await sleep(RENAME_FIRST_DELAY_MS * 2 ** (attempt - 1));
    }
  }
}

async function writeOnce(filePath: string, content: string): Promise<void> {
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, content, 'utf8');
    await renameWithRetry(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** Writes a temp file, then renames it, so a crash never leaves a half written file. Writes to one path run in order. */
export function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const previous = queues.get(filePath) ?? Promise.resolve();
  const run = previous.then(() => writeOnce(filePath, content));
  const tail = run.catch(() => undefined);
  queues.set(filePath, tail);
  void tail.then(() => {
    if (queues.get(filePath) === tail) queues.delete(filePath);
  });
  return run;
}
