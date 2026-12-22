import { HttpError } from '../errors.js';
import type { HarnessSettings } from './settings.js';

const PRIORITIES = ['interactive', 'normal', 'background'] as const;
export type Priority = (typeof PRIORITIES)[number];

const RANK: Record<Priority, number> = { interactive: 0, normal: 1, background: 2 };
const MS_PER_S = 1000;
const RETRY_AFTER_S = 5;

export function parsePriority(raw: string | undefined): Priority {
  const value = raw?.trim().toLowerCase();
  return PRIORITIES.find((priority) => priority === value) ?? 'normal';
}

export interface Slot {
  waitMs: number;
  /** Safe to call more than once. */
  release: () => void;
}

export interface QueueRequest {
  priority: Priority;
  model: string | null;
  path: string;
  signal?: AbortSignal;
}

export interface QueueEntryInfo {
  id: number;
  priority: Priority;
  model: string | null;
  path: string;
  /** Milliseconds since the request joined the queue (waiting) or started (running). */
  ageMs: number;
}

export interface QueueSnapshot {
  maxConcurrent: number;
  maxQueue: number;
  currentModel: string | null;
  running: QueueEntryInfo[];
  waiting: QueueEntryInfo[];
}

interface Waiter {
  id: number;
  request: QueueRequest;
  enqueuedAt: number;
  /** Set when a request for the loaded model went before this one. */
  bypassedSince: number | null;
  grant: (slot: Slot) => void;
  fail: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Running {
  id: number;
  request: QueueRequest;
  startedAt: number;
}

export type QueueLimits = Pick<HarnessSettings['queue'], 'maxConcurrent' | 'maxQueue' | 'timeoutS' | 'maxSwapDelayS'>;

/** Fair request queue. Priority first, then the loaded model (bounded by maxSwapDelayS), then arrival order. */
export class RequestQueue {
  private waiting: Waiter[] = [];
  private running: Running[] = [];
  private nextId = 1;
  private currentModel: string | null = null;

  constructor(
    private readonly limits: () => QueueLimits,
    private readonly now: () => number = Date.now,
  ) {}

  /** Model of the most recently started request. Ollama has it loaded unless it was unloaded since. */
  get loadedModel(): string | null {
    return this.currentModel;
  }

  isIdle(): boolean {
    return this.running.length === 0 && this.waiting.length === 0;
  }

  snapshot(): QueueSnapshot {
    const now = this.now();
    const { maxConcurrent, maxQueue } = this.limits();
    const info = (id: number, request: QueueRequest, since: number): QueueEntryInfo => ({
      id, priority: request.priority, model: request.model, path: request.path, ageMs: now - since,
    });
    return {
      maxConcurrent,
      maxQueue,
      currentModel: this.currentModel,
      running: this.running.map((entry) => info(entry.id, entry.request, entry.startedAt)),
      waiting: this.waiting.map((entry) => info(entry.id, entry.request, entry.enqueuedAt)),
    };
  }

  acquire(request: QueueRequest): Promise<Slot> {
    const { maxConcurrent, maxQueue, timeoutS } = this.limits();
    if (request.signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
    if (this.running.length < maxConcurrent && this.waiting.length === 0) return Promise.resolve(this.start(request, this.nextId++, this.now()));
    if (this.waiting.length >= maxQueue) {
      return Promise.reject(new QueueFullError(`The request queue is full (${maxQueue} waiting). Try again later.`));
    }
    return new Promise<Slot>((resolve, reject) => {
      const waiter: Waiter = {
        id: this.nextId++,
        request,
        enqueuedAt: this.now(),
        bypassedSince: null,
        grant: resolve,
        fail: reject,
        timer: setTimeout(() => {
          this.remove(waiter);
          reject(new QueueFullError(`The request waited more than ${timeoutS} s in the queue.`));
        }, timeoutS * MS_PER_S),
      };
      waiter.timer.unref();
      request.signal?.addEventListener('abort', () => {
        if (!this.remove(waiter)) return;
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
      this.waiting.push(waiter);
    });
  }

  private remove(waiter: Waiter): boolean {
    const index = this.waiting.indexOf(waiter);
    if (index === -1) return false;
    this.waiting.splice(index, 1);
    clearTimeout(waiter.timer);
    return true;
  }

  private start(request: QueueRequest, id: number, enqueuedAt: number): Slot {
    const startedAt = this.now();
    const entry: Running = { id, request, startedAt };
    this.running.push(entry);
    if (request.model !== null) this.currentModel = request.model;
    let released = false;
    return {
      waitMs: startedAt - enqueuedAt,
      release: () => {
        if (released) return;
        released = true;
        this.running = this.running.filter((item) => item !== entry);
        this.dispatch();
      },
    };
  }

  private dispatch(): void {
    const { maxConcurrent } = this.limits();
    while (this.running.length < maxConcurrent) {
      const next = this.pick();
      if (!next) return;
      this.remove(next);
      next.grant(this.start(next.request, next.id, next.enqueuedAt));
    }
  }

  /** Best waiter by priority and arrival, unless a same-priority waiter uses the loaded model and the head has not waited too long. */
  private pick(): Waiter | null {
    const ordered = [...this.waiting].sort((a, b) => RANK[a.request.priority] - RANK[b.request.priority] || a.enqueuedAt - b.enqueuedAt);
    const head = ordered[0];
    if (!head || this.currentModel === null || head.request.model === this.currentModel) return head ?? null;
    const now = this.now();
    const bound = this.limits().maxSwapDelayS * MS_PER_S;
    if (bound === 0) return head;
    if (head.bypassedSince !== null && now - head.bypassedSince >= bound) return head;
    const sameModel = ordered.find((w) => w.request.priority === head.request.priority && w.request.model === this.currentModel);
    if (!sameModel) return head;
    head.bypassedSince ??= now;
    return sameModel;
  }
}

/** 503 with Retry-After. */
export class QueueFullError extends HttpError {
  readonly retryAfterS = RETRY_AFTER_S;
  constructor(message: string) {
    super(503, message);
  }
}
