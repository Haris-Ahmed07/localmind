import { HttpError } from '../errors.js';
import { isPlainObject, type JsonObject } from '../presets.js';
import { parseToolCalls, type ModelCaller, type ModelChunk, type StepStats } from './loop.js';

const NDJSON_ERROR_STATUS = 502;

function statsOf(value: JsonObject): StepStats | undefined {
  if (value.done !== true) return undefined;
  const num = (key: string): number => (typeof value[key] === 'number' ? (value[key] as number) : 0);
  return { promptEvalCount: num('prompt_eval_count'), evalCount: num('eval_count'), promptEvalDuration: num('prompt_eval_duration'), evalDuration: num('eval_duration') };
}

function toChunk(value: JsonObject): ModelChunk {
  const message = isPlainObject(value.message) ? value.message : {};
  const chunk: ModelChunk = {};
  if (typeof message.content === 'string' && message.content !== '') chunk.content = message.content;
  if (typeof message.thinking === 'string' && message.thinking !== '') chunk.thinking = message.thinking;
  const calls = parseToolCalls(message.tool_calls);
  if (calls.length > 0) chunk.toolCalls = calls;
  const stats = statsOf(value);
  if (stats) chunk.stats = stats;
  return chunk;
}

/** Calls Ollama /api/chat with stream:true. `base` holds model, options, think and keep_alive. */
export function createOllamaCaller(ollamaUrl: string, base: JsonObject): ModelCaller {
  return async function* call({ messages, tools, signal }) {
    const body: JsonObject = { ...base, messages, stream: true };
    if (tools.length > 0) body.tools = tools;
    let response: Response;
    try {
      response = await fetch(`${ollamaUrl}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new HttpError(NDJSON_ERROR_STATUS, `Ollama is not reachable at ${ollamaUrl}`);
    }
    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => '');
      throw new HttpError(response.status === 200 ? NDJSON_ERROR_STATUS : response.status, text.slice(0, 500) || 'Ollama sent no stream');
    }
    const decoder = new TextDecoder();
    let buffer = '';
    const parse = (line: string): ModelChunk | null => {
      if (line.trim() === '') return null;
      const value: unknown = JSON.parse(line);
      if (!isPlainObject(value)) return null;
      if (typeof value.error === 'string') throw new HttpError(NDJSON_ERROR_STATUS, value.error);
      return toChunk(value);
    };
    for await (const bytes of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(bytes, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const chunk = parse(line);
        if (chunk) yield chunk;
      }
    }
    const last = parse(buffer);
    if (last) yield last;
  };
}
