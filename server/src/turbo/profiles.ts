import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { HttpError } from '../errors.js';
import { writeFileAtomic } from '../atomicFile.js';
import { isPlainObject } from '../presets.js';
import { parseModelName } from './manifest.js';

export const ALIAS_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const CACHE_TYPES = ['f32', 'f16', 'bf16', 'q8_0', 'q4_0', 'q4_1', 'iq4_nl', 'q5_0', 'q5_1'] as const;
export type CacheType = (typeof CACHE_TYPES)[number];
// A quantized V cache needs flash attention in llama.cpp.
const FULL_PRECISION_V: readonly CacheType[] = ['f32', 'f16', 'bf16'];
const MAX_LAYERS = 999;

export interface TurboProfile {
  ollamaModel: string;
  nGpuLayers: number;
  nCpuMoe?: number;
  cpuMoe?: boolean;
  ctxSize: number;
  threads?: number;
  batch?: number;
  ubatch?: number;
  flashAttn: boolean;
  cacheTypeK: CacheType;
  cacheTypeV: CacheType;
  mlock?: boolean;
  noMmap?: boolean;
}

export type ProfileMap = Record<string, TurboProfile>;

const ALLOWED_KEYS = new Set([
  'ollamaModel', 'nGpuLayers', 'nCpuMoe', 'cpuMoe', 'ctxSize', 'threads', 'batch', 'ubatch', 'flashAttn', 'cacheTypeK', 'cacheTypeV', 'mlock', 'noMmap',
]);

function integer(raw: JsonLike, key: string, min: number, max: number): number | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `"${key}" must be an integer from ${min} to ${max}`);
  }
  return value;
}

function bool(raw: JsonLike, key: string): boolean | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new HttpError(400, `"${key}" must be true or false`);
  return value;
}

function cacheType(raw: JsonLike, key: string): CacheType {
  const value = raw[key] ?? 'q8_0';
  if (typeof value !== 'string' || !(CACHE_TYPES as readonly string[]).includes(value)) {
    throw new HttpError(400, `"${key}" must be one of ${CACHE_TYPES.join(', ')}`);
  }
  return value as CacheType;
}

type JsonLike = Record<string, unknown>;

export function validateAlias(alias: unknown): string {
  if (typeof alias !== 'string' || !ALIAS_PATTERN.test(alias)) {
    throw new HttpError(400, 'Alias must match ^[a-z0-9][a-z0-9._-]{0,63}$');
  }
  return alias;
}

/** Fills the defaults and rejects every unknown key. Nothing free-form reaches the command line. */
export function validateProfile(input: unknown): TurboProfile {
  if (!isPlainObject(input)) throw new HttpError(400, 'Profile must be a JSON object');
  for (const key of Object.keys(input)) if (!ALLOWED_KEYS.has(key)) throw new HttpError(400, `Unknown profile key "${key}"`);
  if (typeof input.ollamaModel !== 'string') throw new HttpError(400, '"ollamaModel" must be a string');
  parseModelName(input.ollamaModel);

  const profile: TurboProfile = {
    ollamaModel: input.ollamaModel,
    nGpuLayers: integer(input, 'nGpuLayers', 0, MAX_LAYERS) ?? 99,
    ctxSize: integer(input, 'ctxSize', 256, 4_194_304) ?? 8192,
    flashAttn: bool(input, 'flashAttn') ?? true,
    cacheTypeK: cacheType(input, 'cacheTypeK'),
    cacheTypeV: cacheType(input, 'cacheTypeV'),
  };
  const optional = {
    nCpuMoe: integer(input, 'nCpuMoe', 0, MAX_LAYERS),
    threads: integer(input, 'threads', 1, 512),
    batch: integer(input, 'batch', 1, 65536),
    ubatch: integer(input, 'ubatch', 1, 65536),
    cpuMoe: bool(input, 'cpuMoe'),
    mlock: bool(input, 'mlock'),
    noMmap: bool(input, 'noMmap'),
  };
  for (const [key, value] of Object.entries(optional)) if (value !== undefined) Object.assign(profile, { [key]: value });
  if (!profile.flashAttn && !FULL_PRECISION_V.includes(profile.cacheTypeV)) {
    throw new HttpError(400, 'A quantized V cache needs flash attention. Turn it on or use f16 for cacheTypeV.');
  }
  return profile;
}

export class ProfileStore {
  private profiles: ProfileMap = {};
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {
    mkdirSync(path.dirname(filePath), { recursive: true });
    if (!existsSync(filePath)) return;
    try {
      const raw: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
      if (!isPlainObject(raw)) throw new Error('file must hold a JSON object');
      for (const [alias, profile] of Object.entries(raw)) this.profiles[validateAlias(alias)] = validateProfile(profile);
    } catch (error) {
      throw new Error(`Cannot read ${filePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  }

  all(): ProfileMap {
    return { ...this.profiles };
  }

  get(alias: string): TurboProfile | undefined {
    return Object.hasOwn(this.profiles, alias) ? this.profiles[alias] : undefined;
  }

  async set(alias: string, profile: TurboProfile): Promise<void> {
    this.profiles = { ...this.profiles, [alias]: profile };
    await this.persist();
  }

  async remove(alias: string): Promise<boolean> {
    if (!Object.hasOwn(this.profiles, alias)) return false;
    this.profiles = Object.fromEntries(Object.entries(this.profiles).filter(([name]) => name !== alias));
    await this.persist();
    return true;
  }

  private persist(): Promise<void> {
    const snapshot = JSON.stringify(this.profiles, null, 2);
    const run = (): Promise<void> => writeFileAtomic(this.filePath, snapshot);
    this.writeQueue = this.writeQueue.then(run, run);
    return this.writeQueue;
  }
}
