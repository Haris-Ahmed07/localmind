import { randomUUID } from 'node:crypto';
import { HttpError } from '../errors.js';
import type { Embedder } from './embed.js';
import type { KnowledgeStore } from './store.js';

export type ReindexScope = 'all' | 'unembedded';

export interface ReindexError {
  collection: string;
  docId: string;
  name: string;
  message: string;
}

export interface ReindexJob {
  id: string;
  scope: ReindexScope;
  model: string;
  status: 'running' | 'done' | 'failed';
  total: number;
  done: number;
  failed: number;
  errors: ReindexError[];
  startedAt: string;
  finishedAt: string | null;
}

const KEEP_JOBS = 10;
const MAX_ERRORS = 20;

/** Background re-embedding. One job runs at a time. Progress is in `list()`. */
export class ReindexJobs {
  private jobs: ReindexJob[] = [];
  private current: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: KnowledgeStore,
    private readonly embed: Embedder,
    private readonly model: () => string,
  ) {}

  list(): ReindexJob[] {
    return [...this.jobs].reverse();
  }

  /** Resolves when the running job has ended. Tests use it. */
  idle(): Promise<void> {
    return this.current;
  }

  unembeddedCount(): number {
    return this.store.allDocuments().filter(({ doc }) => !doc.embedded).length;
  }

  start(scope: ReindexScope): ReindexJob {
    const model = this.model();
    if (model === '') throw new HttpError(400, 'No embedding model is set. Choose one in the Harness tab first.');
    if (this.jobs.some((job) => job.status === 'running')) throw new HttpError(409, 'A re-embed job is already running');
    const targets = this.store.allDocuments().filter(({ doc }) => scope === 'all' || !doc.embedded);
    const job: ReindexJob = {
      id: randomUUID(), scope, model, status: 'running', total: targets.length, done: 0, failed: 0, errors: [],
      startedAt: new Date().toISOString(), finishedAt: null,
    };
    this.jobs = [...this.jobs, job].slice(-KEEP_JOBS);
    this.current = this.run(job, targets);
    return job;
  }

  private async run(job: ReindexJob, targets: ReturnType<KnowledgeStore['allDocuments']>): Promise<void> {
    for (const { collection, doc } of targets) {
      try {
        await this.store.reindexDocument(collection, doc.id, this.embed);
        job.done += 1;
      } catch (error) {
        job.failed += 1;
        if (job.errors.length < MAX_ERRORS) job.errors.push({ collection, docId: doc.id, name: doc.name, message: error instanceof Error ? error.message : String(error) });
      }
    }
    job.status = job.failed > 0 && job.done === 0 && job.total > 0 ? 'failed' : 'done';
    job.finishedAt = new Date().toISOString();
  }
}
