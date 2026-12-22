import { ApiError } from './api.js';

/** The answer of POST /agent/sessions/:id/files. */
export interface UploadResult {
  docId: string;
  name: string;
  chars: number;
  chunks: number;
  preview: string;
  embedded: boolean;
}

export type UploadState =
  | { status: 'uploading' }
  | { status: 'done'; result: UploadResult }
  | { status: 'error'; message: string };

export type UploadTone = 'busy' | 'ok' | 'warn' | 'error';

export interface UploadView {
  label: string;
  tone: UploadTone;
  /** Longer text for the tooltip and screen readers. */
  detail: string;
}

const HTTP_BUSY = 409;
const HTTP_TOO_LARGE = 413;
const HTTP_UNREADABLE = 422;

export function describeUpload(state: UploadState): UploadView {
  if (state.status === 'uploading') return { label: 'Uploading…', tone: 'busy', detail: 'Reading and indexing the file.' };
  if (state.status === 'error') return { label: 'Failed', tone: 'error', detail: state.message };
  if (!state.result.embedded) {
    return { label: 'Saved', tone: 'warn', detail: 'Saved. It will be searchable after you pull an embedding model.' };
  }
  const chunks = state.result.chunks;
  return { label: 'Ready', tone: 'ok', detail: `Ready: ${chunks} ${chunks === 1 ? 'passage' : 'passages'} can be searched.` };
}

/** A readable reason for a failed upload. The server message is kept for a file it cannot read. */
export function uploadErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : 'The upload failed.';
  if (error.status === HTTP_BUSY) return 'This chat is busy. Attach the file when the reply ends.';
  if (error.status === HTTP_TOO_LARGE) return 'The file is too large.';
  if (error.status === HTTP_UNREADABLE) return error.message;
  return error.message;
}

export const isUploading = (states: readonly UploadState[]): boolean => states.some((state) => state.status === 'uploading');

export const hasUnembedded = (states: readonly UploadState[]): boolean =>
  states.some((state) => state.status === 'done' && !state.result.embedded);
