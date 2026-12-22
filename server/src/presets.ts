import { mkdirSync, readFileSync, existsSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface Preset {
  options?: Record<string, unknown>;
  keep_alive?: string | number;
  system?: string;
  think?: boolean;
}

export type PresetMap = Record<string, Preset>;
export type JsonObject = Record<string, unknown>;

const PRESET_KEYS = ['options', 'keep_alive', 'system', 'think'] as const;
const MAX_MODEL_NAME_LENGTH = 200;
// Names that break a plain object used as a map.
const FORBIDDEN_NAMES = new Set(['__proto__', 'constructor', 'prototype']);
/** Preset key that applies to every model. */
export const GLOBAL_PRESET_KEY = '*';

export class PresetValidationError extends Error {}

export function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateModelName(model: unknown): string {
  if (typeof model !== 'string' || model.trim() === '' || model.length > MAX_MODEL_NAME_LENGTH) {
    throw new PresetValidationError('Model name must be a non-empty string');
  }
  if (FORBIDDEN_NAMES.has(model)) throw new PresetValidationError(`Model name "${model}" is not allowed`);
  return model;
}

export function validatePreset(input: unknown): Preset {
  if (!isPlainObject(input)) throw new PresetValidationError('Preset must be a JSON object');
  for (const key of Object.keys(input)) {
    if (!(PRESET_KEYS as readonly string[]).includes(key)) {
      throw new PresetValidationError(`Unknown preset key "${key}"`);
    }
  }
  const preset: Preset = {};
  if (input.options !== undefined) {
    if (!isPlainObject(input.options)) throw new PresetValidationError('"options" must be an object');
    preset.options = input.options;
  }
  if (input.keep_alive !== undefined) {
    const value = input.keep_alive;
    const valid = typeof value === 'string' ? value.trim() !== '' : typeof value === 'number' && Number.isFinite(value);
    if (!valid) throw new PresetValidationError('"keep_alive" must be a string or a number');
    preset.keep_alive = value as string | number;
  }
  if (input.system !== undefined) {
    if (typeof input.system !== 'string') throw new PresetValidationError('"system" must be a string');
    preset.system = input.system;
  }
  if (input.think !== undefined) {
    if (typeof input.think !== 'boolean') throw new PresetValidationError('"think" must be a boolean');
    preset.think = input.think;
  }
  return preset;
}

export function parsePresetMap(raw: unknown): PresetMap {
  if (!isPlainObject(raw)) throw new PresetValidationError('presets file must hold a JSON object');
  const map: PresetMap = {};
  for (const [model, preset] of Object.entries(raw)) map[validateModelName(model)] = validatePreset(preset);
  return map;
}

export class PresetStore {
  private presets: PresetMap = {};
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    if (existsSync(filePath)) {
      try {
        this.presets = parsePresetMap(JSON.parse(readFileSync(filePath, 'utf8')));
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Cannot read ${filePath}: ${reason}`, { cause: error });
      }
    }
  }

  all(): PresetMap {
    return { ...this.presets };
  }

  get(model: string): Preset | undefined {
    return Object.hasOwn(this.presets, model) ? this.presets[model] : undefined;
  }

  /** Preset for a model with the global "*" preset as the base. */
  resolve(model: string | null): Preset | undefined {
    const global = this.get(GLOBAL_PRESET_KEY);
    return mergePresets(global, model === null || model === GLOBAL_PRESET_KEY ? undefined : this.get(model));
  }

  async set(model: string, preset: Preset): Promise<void> {
    this.presets = { ...this.presets, [model]: preset };
    await this.persist();
  }

  async remove(model: string): Promise<boolean> {
    if (!Object.hasOwn(this.presets, model)) return false;
    this.presets = Object.fromEntries(Object.entries(this.presets).filter(([name]) => name !== model));
    await this.persist();
    return true;
  }

  // Write a temp file, then rename it, so a crash never leaves a half written file.
  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.presets, null, 2);
    const tempPath = `${this.filePath}.tmp`;
    const run = async (): Promise<void> => {
      await writeFile(tempPath, snapshot, 'utf8');
      await rename(tempPath, this.filePath);
    };
    this.writeQueue = this.writeQueue.then(run, run);
    return this.writeQueue;
  }
}

/** The model preset wins over the global preset. Options merge key by key. */
export function mergePresets(global: Preset | undefined, specific: Preset | undefined): Preset | undefined {
  if (!global) return specific;
  if (!specific) return global;
  const merged: Preset = { ...global, ...specific };
  if (global.options || specific.options) merged.options = { ...global.options, ...specific.options };
  return merged;
}

function fillMissing(target: JsonObject, key: string, value: unknown): void {
  if (target[key] === undefined || target[key] === null) target[key] = value;
}

function mergeOptions(body: JsonObject, defaults: Record<string, unknown>): void {
  if (body.options === undefined || body.options === null) {
    body.options = { ...defaults };
    return;
  }
  if (!isPlainObject(body.options)) return;
  const merged = { ...body.options };
  for (const [key, value] of Object.entries(defaults)) fillMissing(merged, key, value);
  body.options = merged;
}

export type NativeEndpoint = 'chat' | 'generate' | 'embed';

function hasSystemMessage(messages: unknown): boolean {
  return Array.isArray(messages) && messages.some((m) => isPlainObject(m) && m.role === 'system');
}

/** Client values always win. Only missing keys are filled. */
export function applyNativePreset(endpoint: NativeEndpoint, body: JsonObject, preset: Preset, thinkAllowed = true): JsonObject {
  const result: JsonObject = { ...body };
  if (preset.options) mergeOptions(result, preset.options);
  if (preset.keep_alive !== undefined) fillMissing(result, 'keep_alive', preset.keep_alive);
  if (endpoint === 'embed') return result;
  if (preset.think !== undefined && thinkAllowed) fillMissing(result, 'think', preset.think);
  if (preset.system !== undefined) {
    if (endpoint === 'generate') {
      fillMissing(result, 'system', preset.system);
    } else if (Array.isArray(result.messages) && !hasSystemMessage(result.messages)) {
      // /api/chat has no "system" field, so the preset becomes the first message.
      result.messages = [{ role: 'system', content: preset.system }, ...result.messages];
    }
  }
  return result;
}

/** Only keys that exist in the OpenAI format are mapped. */
export function applyOpenAiPreset(body: JsonObject, preset: Preset): JsonObject {
  const result: JsonObject = { ...body };
  const options = preset.options;
  if (!options) return result;
  for (const key of ['temperature', 'top_p', 'seed', 'stop'] as const) {
    if (options[key] !== undefined) fillMissing(result, key, options[key]);
  }
  if (options.num_predict !== undefined) fillMissing(result, 'max_tokens', options.num_predict);
  return result;
}

const NATIVE_PATHS: Record<string, NativeEndpoint> = {
  '/api/chat': 'chat',
  '/api/generate': 'generate',
  '/api/embed': 'embed',
};
const OPENAI_PATHS = new Set(['/v1/chat/completions', '/v1/completions']);

export function applyPresetForPath(requestPath: string, body: JsonObject, preset: Preset, thinkAllowed = true): JsonObject {
  const native = NATIVE_PATHS[requestPath];
  if (native) return applyNativePreset(native, body, preset, thinkAllowed);
  if (OPENAI_PATHS.has(requestPath)) return applyOpenAiPreset(body, preset);
  return body;
}
