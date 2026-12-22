import type { NativeKind } from './translate.js';
import { isTurboModel } from './args.js';

// Ollama requests that load a model into VRAM. Turbo must stop first.
const OLLAMA_INFERENCE_PATHS = new Set(['/api/chat', '/api/generate', '/api/embed', '/api/embeddings', '/v1/chat/completions', '/v1/completions', '/v1/embeddings']);
const FORWARDED_PATHS = new Set(['/v1/chat/completions', '/v1/completions', '/v1/embeddings']);
const NATIVE_KINDS: Record<string, NativeKind> = { '/api/chat': 'chat', '/api/generate': 'generate' };

export type Route =
  | { kind: 'listing' }
  | { kind: 'ollama'; stopTurbo: boolean }
  | { kind: 'show' }
  | { kind: 'native'; native: NativeKind }
  | { kind: 'forward' }
  | { kind: 'unsupported' };

/** Decides who answers a request: Ollama, a merged listing, or the turbo server. */
export function decideRoute(method: string, path: string, model: unknown): Route {
  // Listings are always merged: they hold the virtual router/auto model even when turbo is off.
  if (method === 'GET' && (path === '/api/tags' || path === '/v1/models')) return { kind: 'listing' };
  if ((method !== 'POST' && method !== 'DELETE') || !isTurboModel(model)) {
    return { kind: 'ollama', stopTurbo: method === 'POST' && OLLAMA_INFERENCE_PATHS.has(path) };
  }
  if (path === '/api/show') return { kind: 'show' };
  const native = NATIVE_KINDS[path];
  if (native) return { kind: 'native', native };
  return FORWARDED_PATHS.has(path) ? { kind: 'forward' } : { kind: 'unsupported' };
}
