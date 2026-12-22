import type { Response } from 'express';

/** Values that the harness middleware leaves on the response for later handlers and the request log. */
export interface HarnessLocals {
  releaseSlot?: () => void;
  queueWaitMs?: number;
  thinkIgnored?: boolean;
  /** False when the model is known to have no thinking capability. */
  thinkSupported?: boolean;
  /** The thinking mode of the model, when it is known. */
  thinkMode?: 'none' | 'optional' | 'always';
  tools?: string[];
  routedFrom?: string;
}

export function localsOf(res: Response): HarnessLocals {
  return res.locals as HarnessLocals;
}

/** Releases the queue slot. Handlers call this after the upstream request has ended or been aborted. */
export function releaseSlot(res: Response): void {
  localsOf(res).releaseSlot?.();
}

const ABORT_KEY = Symbol('clientAbort');

/**
 * One AbortController per response. It aborts when the client leaves before the reply ends.
 * Create it early (before a queue wait or a cold start), so a late handler still sees a client that is gone already.
 */
export function clientAbort(res: Response): AbortController {
  const store = res.locals as Record<symbol, AbortController | undefined>;
  const existing = store[ABORT_KEY];
  if (existing) return existing;
  const controller = new AbortController();
  store[ABORT_KEY] = controller;
  if (res.destroyed && !res.writableEnded) controller.abort();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });
  return controller;
}

/** Writes a chunk and waits for drain. Stops waiting when the response closes. Returns false when the response is gone. */
export async function writeWithBackpressure(res: Response, chunk: string | Uint8Array): Promise<boolean> {
  if (res.destroyed) return false;
  if (res.write(chunk)) return true;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      res.off('drain', done);
      res.off('close', done);
      resolve();
    };
    res.once('drain', done);
    res.once('close', done);
  });
  return !res.destroyed;
}
