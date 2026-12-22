const KEY_STORAGE = 'aiServer.apiKey';
const STATUS_UNAUTHORIZED = 401;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export function saveApiKey(key: string): void {
  localStorage.setItem(KEY_STORAGE, key);
}

function authHeaders(): Record<string, string> {
  const key = localStorage.getItem(KEY_STORAGE);
  return key ? { Authorization: `Bearer ${key}` } : {};
}

async function errorMessage(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && 'error' in parsed) {
      const { error } = parsed;
      return typeof error === 'string' ? error : JSON.stringify(error);
    }
  } catch {
    // The body is not JSON. Use the plain text below.
  }
  return text || response.statusText || `HTTP ${response.status}`;
}

export function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** Adds the API key and turns every failure into an ApiError with a readable message. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(authHeaders())) headers.set(name, value);
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new ApiError(0, 'Cannot reach LocalMind. Check that it is running.');
  }
  if (response.status === STATUS_UNAUTHORIZED) {
    unauthorizedHandler?.();
    throw new ApiError(response.status, 'Unauthorized: enter a valid API key.');
  }
  if (!response.ok) {
    const message = await errorMessage(response);
    const hint = response.status === 502 ? ' Is Ollama running?' : '';
    throw new ApiError(response.status, `${message}${hint}`);
  }
  return response;
}

export async function apiJson<T>(path: string, init?: RequestInit, signal?: AbortSignal): Promise<T> {
  const response = await apiFetch(path, { ...init, signal });
  return (await response.json()) as T;
}

export function jsonInit(method: string, body: unknown, signal?: AbortSignal, headers: Record<string, string> = {}): RequestInit {
  return { method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal };
}

export async function postJson<T>(path: string, body: unknown, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> {
  return apiJson<T>(path, jsonInit('POST', body, undefined, headers), signal);
}

/** Reads an NDJSON response and calls onObject for each line. */
export async function streamNdjson(
  path: string,
  body: unknown,
  signal: AbortSignal,
  onObject: (value: unknown) => void,
  headers?: Record<string, string>,
): Promise<void> {
  const response = await apiFetch(path, jsonInit('POST', body, signal, headers));
  if (!response.body) throw new ApiError(0, 'The server sent no stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) onObject(JSON.parse(line));
  }
  if (buffer.trim()) onObject(JSON.parse(buffer));
}
