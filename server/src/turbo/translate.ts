import { isPlainObject, type JsonObject } from '../presets.js';

const NS_PER_MS = 1e6;

export type NativeKind = 'chat' | 'generate';

type JsonValue = unknown;

function num(value: JsonValue): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function record(value: JsonValue): JsonObject {
  return isPlainObject(value) ? value : {};
}

function imagePart(base64: string): JsonObject {
  const url = base64.startsWith('data:') ? base64 : `data:image/png;base64,${base64}`;
  return { type: 'image_url', image_url: { url } };
}

function convertMessage(raw: JsonValue): JsonObject {
  const message = record(raw);
  const images = Array.isArray(message.images) ? message.images.filter((i): i is string => typeof i === 'string') : [];
  const rest: JsonObject = { ...message };
  delete rest.images;
  if (images.length === 0) return rest;
  const text = typeof message.content === 'string' ? message.content : '';
  return { ...rest, content: [{ type: 'text', text }, ...images.map(imagePart)] };
}

// Ollama option name -> OpenAI/llama-server body key.
const OPTION_KEYS: Array<[string, string]> = [
  ['temperature', 'temperature'], ['top_p', 'top_p'], ['top_k', 'top_k'], ['min_p', 'min_p'],
  ['repeat_penalty', 'repeat_penalty'], ['seed', 'seed'], ['stop', 'stop'],
];

/** Turns an Ollama /api/chat or /api/generate body into an OpenAI chat body for llama-server. */
export function nativeToOpenAi(kind: NativeKind, body: JsonObject, model: string): JsonObject {
  const messages: unknown[] = [];
  if (kind === 'generate') {
    if (typeof body.system === 'string' && body.system) messages.push({ role: 'system', content: body.system });
    const images = Array.isArray(body.images) ? body.images : [];
    messages.push(convertMessage({ role: 'user', content: typeof body.prompt === 'string' ? body.prompt : '', images }));
  } else if (Array.isArray(body.messages)) {
    messages.push(...body.messages.map(convertMessage));
  }
  // cache_prompt lets llama-server reuse the prompt prefix of the previous request.
  const result: JsonObject = { model, messages, stream: body.stream !== false, cache_prompt: true };
  const options = record(body.options);
  for (const [from, to] of OPTION_KEYS) if (options[from] !== undefined) result[to] = options[from];
  const predict = num(options.num_predict);
  if (predict !== undefined && predict > 0) result.max_tokens = predict;
  if (body.format === 'json') result.response_format = { type: 'json_object' };
  if (typeof body.think === 'boolean') result.chat_template_kwargs = { enable_thinking: body.think };
  if (Array.isArray(body.tools)) result.tools = body.tools;
  return result;
}

interface Timings {
  evalCount: number | null;
  evalDuration: number | null;
  promptEvalCount: number | null;
  promptEvalDuration: number | null;
}

function readTimings(payload: JsonObject): Timings {
  const timings = record(payload.timings);
  const usage = record(payload.usage);
  const ms = (value: number | undefined): number | null => (value === undefined ? null : Math.round(value * NS_PER_MS));
  return {
    evalCount: num(timings.predicted_n) ?? num(usage.completion_tokens) ?? null,
    evalDuration: ms(num(timings.predicted_ms)),
    promptEvalCount: num(timings.prompt_n) ?? num(usage.prompt_tokens) ?? null,
    promptEvalDuration: ms(num(timings.prompt_ms)),
  };
}

function finalFields(timings: Timings, doneReason: string): JsonObject {
  return {
    done: true,
    done_reason: doneReason,
    total_duration: (timings.evalDuration ?? 0) + (timings.promptEvalDuration ?? 0),
    load_duration: 0,
    prompt_eval_count: timings.promptEvalCount ?? 0,
    prompt_eval_duration: timings.promptEvalDuration ?? 0,
    eval_count: timings.evalCount ?? 0,
    eval_duration: timings.evalDuration ?? 0,
  };
}

function piece(kind: NativeKind, model: string, content: string, thinking: string, now: Date): JsonObject {
  const base = { model, created_at: now.toISOString() };
  if (kind === 'generate') return { ...base, response: content, ...(thinking && { thinking }), done: false };
  return { ...base, message: { role: 'assistant', content, ...(thinking && { thinking }) }, done: false };
}

/** One OpenAI reply (no stream) in Ollama format. */
export function openAiToNative(kind: NativeKind, payload: JsonObject, model: string, now = new Date()): JsonObject {
  const choice = record(Array.isArray(payload.choices) ? payload.choices[0] : undefined);
  const message = record(choice.message);
  const content = typeof message.content === 'string' ? message.content : '';
  const thinking = typeof message.reasoning_content === 'string' ? message.reasoning_content : '';
  const reason = typeof choice.finish_reason === 'string' ? choice.finish_reason : 'stop';
  const base = piece(kind, model, content, thinking, now);
  if (kind === 'chat' && Array.isArray(message.tool_calls)) {
    (base.message as JsonObject).tool_calls = message.tool_calls;
  }
  return { ...base, ...finalFields(readTimings(payload), reason) };
}

/** Reads SSE text and writes NDJSON lines in Ollama format. The last line has the timings. */
export class SseToNdjson {
  private buffer = '';
  private finishReason = 'stop';
  private timings: Timings = { evalCount: null, evalDuration: null, promptEvalCount: null, promptEvalDuration: null };
  private finished = false;

  constructor(
    private readonly kind: NativeKind,
    private readonly model: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  push(text: string): string[] {
    this.buffer += text;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    return lines.flatMap((line) => this.handleLine(line));
  }

  end(): string[] {
    const rest = this.buffer.trim() === '' ? [] : this.handleLine(this.buffer);
    this.buffer = '';
    return [...rest, ...this.finish()];
  }

  private handleLine(line: string): string[] {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return [];
    const data = trimmed.slice('data:'.length).trim();
    if (data === '[DONE]') return this.finish();
    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return [];
    }
    const event = record(payload);
    const received = readTimings(event);
    this.timings = {
      evalCount: received.evalCount ?? this.timings.evalCount,
      evalDuration: received.evalDuration ?? this.timings.evalDuration,
      promptEvalCount: received.promptEvalCount ?? this.timings.promptEvalCount,
      promptEvalDuration: received.promptEvalDuration ?? this.timings.promptEvalDuration,
    };
    const choice = record(Array.isArray(event.choices) ? event.choices[0] : undefined);
    if (typeof choice.finish_reason === 'string') this.finishReason = choice.finish_reason;
    const delta = record(choice.delta);
    const content = typeof delta.content === 'string' ? delta.content : '';
    const thinking = typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';
    if (!content && !thinking) return [];
    return [JSON.stringify(piece(this.kind, this.model, content, thinking, this.now())) + '\n'];
  }

  private finish(): string[] {
    if (this.finished) return [];
    this.finished = true;
    const final = { ...piece(this.kind, this.model, '', '', this.now()), ...finalFields(this.timings, this.finishReason) };
    return [JSON.stringify(final) + '\n'];
  }
}

export interface TurboModelInfo {
  alias: string;
  sizeBytes: number;
  contextLength: number;
}

export function tagEntry({ alias, sizeBytes }: TurboModelInfo, now = new Date()): JsonObject {
  const name = `turbo/${alias}`;
  return {
    name, model: name, modified_at: now.toISOString(), size: sizeBytes, digest: '',
    details: { format: 'gguf', family: 'turbo', families: ['turbo'], parameter_size: '', quantization_level: '' },
  };
}

export function openAiModelEntry(alias: string, now = new Date()): JsonObject {
  return { id: `turbo/${alias}`, object: 'model', created: Math.floor(now.getTime() / 1000), owned_by: 'turbo' };
}

export function showEntry(info: TurboModelInfo): JsonObject {
  return {
    modelfile: `# Turbo model (llama.cpp). Settings are load-time settings of the profile "${info.alias}".`,
    parameters: '',
    template: '',
    details: { format: 'gguf', family: 'turbo', families: ['turbo'], parameter_size: '', quantization_level: '' },
    model_info: { 'turbo.context_length': info.contextLength },
    capabilities: ['completion'],
  };
}
