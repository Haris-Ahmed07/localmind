import { ApiError } from '../lib/api.js';
import { errorText } from '../lib/format.js';

export type ChatErrorKind = 'model-missing' | 'ollama-down' | 'out-of-memory' | 'other';

export interface ChatErrorInfo {
  kind: ChatErrorKind;
  message: string;
}

export function describeChatError(error: unknown, model: string): ChatErrorInfo {
  const text = errorText(error);
  const status = error instanceof ApiError ? error.status : null;
  if (status === 404 || /not found/i.test(text)) return { kind: 'model-missing', message: `Model "${model}" was not found.` };
  if (status === 502 || status === 0) return { kind: 'ollama-down', message: `Cannot reach Ollama. Check that Ollama runs on the PC. (${text})` };
  if (/memory|alloc|cuda|oom/i.test(text)) {
    return { kind: 'out-of-memory', message: `Out of memory. Lower the context size in the settings or use a smaller model. (${text})` };
  }
  return { kind: 'other', message: text };
}
