import { isPlainObject, type JsonObject } from './presets.js';

const REQUEST_TIMEOUT_MS = 3000;

async function request(baseUrl: string, path: string, init: RequestInit): Promise<JsonObject | null> {
  try {
    const response = await fetch(`${baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    return isPlainObject(data) ? data : null;
  } catch {
    return null;
  }
}

export function ollamaGet(baseUrl: string, path: string): Promise<JsonObject | null> {
  return request(baseUrl, path, {});
}

export function ollamaPost(baseUrl: string, path: string, body: JsonObject): Promise<JsonObject | null> {
  return request(baseUrl, path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
