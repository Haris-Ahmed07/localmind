import type { JobsResponse, KnowledgeDoc, ReindexJob } from './api.js';
import { CHAT_UPLOADS } from './api.js';

export type DocKind = 'pdf' | 'document' | 'web' | 'data' | 'code' | 'text';

const KINDS: Array<[DocKind, string[]]> = [
  ['pdf', ['pdf']],
  ['document', ['docx', 'doc', 'odt', 'rtf']],
  ['web', ['html', 'htm', 'css', 'xml']],
  ['data', ['json', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'ini', 'sql']],
  ['code', ['js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'h', 'cpp', 'cs', 'go', 'rs', 'rb', 'php', 'kt', 'swift', 'sh']],
];

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function docKind(name: string): DocKind {
  const extension = extensionOf(name);
  return KINDS.find(([, list]) => list.includes(extension))?.[0] ?? 'text';
}

export type UploadState = 'waiting' | 'uploading' | 'embedding' | 'done' | 'error';

export interface UploadItem {
  id: number;
  name: string;
  state: UploadState;
  /** 0 to 1 of the bytes sent. */
  fraction: number;
  message: string;
  /** False when the text was saved but no embedding model worked. */
  embedded: boolean;
}

/** One short line for the status of an upload. */
export function uploadLabel(item: UploadItem): string {
  switch (item.state) {
    case 'waiting': return 'Waiting';
    case 'uploading': return `Uploading ${Math.round(item.fraction * 100)}%`;
    case 'embedding': return 'Reading and embedding…';
    case 'done': return item.embedded ? 'Done' : 'Saved. Searchable after you pull an embedding model.';
    case 'error': return item.message === '' ? 'Failed' : `Failed: ${item.message}`;
  }
}

/** Where an upload goes next: the bytes are sent, then the server extracts and embeds. */
export function withProgress(item: UploadItem, fraction: number): UploadItem {
  const clamped = Math.min(1, Math.max(0, fraction));
  return { ...item, fraction: clamped, state: clamped >= 1 ? 'embedding' : 'uploading' };
}

export interface JobView {
  running: boolean;
  percent: number;
  total: number;
  done: number;
  failed: number;
  errors: ReindexJob['errors'];
}

/** The newest job decides what the bar shows. The server lists newest first. */
export function jobView(response: JobsResponse | null): JobView | null {
  const job = response?.jobs[0];
  if (!job) return null;
  const finished = job.done + job.failed;
  return {
    running: job.status === 'running',
    percent: job.total === 0 ? 100 : Math.round((finished / job.total) * 100),
    total: job.total,
    done: job.done,
    failed: job.failed,
    errors: job.errors,
  };
}

/** The hash route of the chat that a chat-uploads document came from. */
export function chatHash(collection: string, doc: KnowledgeDoc): string | null {
  const id = doc.metadata?.sessionId;
  return collection === CHAT_UPLOADS && id ? `#/chat/${id}` : null;
}

export function scoreTone(score: number): 'success' | 'warning' | 'neutral' {
  if (score >= 0.6) return 'success';
  if (score >= 0.35) return 'warning';
  return 'neutral';
}

const KB = 1024;
const MB = KB * KB;

/** Document sizes are small, so bytes and KB matter. The shared formatBytes starts at MB. */
export function formatSize(bytes: number): string {
  if (bytes >= MB) return `${(bytes / MB).toFixed(1)} MB`;
  if (bytes >= KB) return `${Math.round(bytes / KB)} KB`;
  return `${bytes} B`;
}

export function shortDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
