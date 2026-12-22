import { ApiError, apiJson, jsonInit } from '../../lib/api.js';
import { openStoredFile } from '../../lib/openFile.js';

const KEY_STORAGE = 'aiServer.apiKey';
const segment = encodeURIComponent;

export const CHAT_UPLOADS = 'chat-uploads';

/** Mirrors PublicDocument on the server. */
export interface KnowledgeDoc {
  id: string;
  name: string;
  chars: number;
  chunks: number;
  createdAt: string;
  size?: number;
  metadata?: { sessionId?: string; uploadedAt?: string };
  embedded: boolean;
  hasFile: boolean;
}

export type JobStatus = 'running' | 'done' | 'failed';

export interface ReindexJob {
  id: string;
  status: JobStatus;
  total: number;
  done: number;
  failed: number;
  errors: Array<{ name: string; message: string }>;
}

export interface JobsResponse {
  jobs: ReindexJob[];
  unembedded: number;
}

export const listDocs = (collection: string, signal?: AbortSignal): Promise<KnowledgeDoc[]> =>
  apiJson<KnowledgeDoc[]>(`/admin/knowledge/${segment(collection)}/documents`, undefined, signal);

export const reindexDoc = (collection: string, docId: string): Promise<unknown> =>
  apiJson(`/admin/knowledge/${segment(collection)}/docs/${segment(docId)}/reindex`, { method: 'POST' });

export const reindexAll = (onlyUnembedded: boolean): Promise<ReindexJob> =>
  apiJson<ReindexJob>('/admin/knowledge/reindex-all', jsonInit('POST', { onlyUnembedded }));

export const loadJobs = (signal?: AbortSignal): Promise<JobsResponse> => apiJson<JobsResponse>('/admin/knowledge/jobs', undefined, signal);

/** The file route needs the API key header, so a plain link cannot be used. Call it from the click handler. Returns true when a blocked tab made it download. */
export const openDocFile = (collection: string, doc: KnowledgeDoc): Promise<boolean> =>
  openStoredFile(`/admin/knowledge/${segment(collection)}/docs/${segment(doc.id)}/file`, doc.name);

/** Posts one file as raw bytes with byte progress. fetch has no upload progress, so this uses XMLHttpRequest. */
export function postFile<T>(url: string, file: File, onProgress: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', url);
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    const key = localStorage.getItem(KEY_STORAGE);
    if (key) request.setRequestHeader('Authorization', `Bearer ${key}`);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onerror = () => reject(new ApiError(0, 'Cannot reach LocalMind. Check that it is running.'));
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve(JSON.parse(request.responseText) as T);
        return;
      }
      let message = request.responseText || request.statusText;
      try {
        const parsed: unknown = JSON.parse(request.responseText);
        if (typeof parsed === 'object' && parsed !== null && 'error' in parsed && typeof parsed.error === 'string') message = parsed.error;
      } catch {
        // Not JSON. Keep the plain text.
      }
      reject(new ApiError(request.status, message || `HTTP ${request.status}`));
    };
    request.send(file);
  });
}

export const uploadWithProgress = (collection: string, file: File, onProgress: (fraction: number) => void): Promise<KnowledgeDoc> =>
  postFile<KnowledgeDoc>(`/admin/knowledge/${segment(collection)}/documents?filename=${segment(file.name)}`, file, onProgress);
