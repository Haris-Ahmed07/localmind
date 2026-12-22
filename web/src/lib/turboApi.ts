import { apiFetch, apiJson, jsonInit, postJson } from './api.js';

export const CACHE_TYPES = ['f16', 'q8_0', 'q4_0', 'bf16', 'f32', 'q4_1', 'iq4_nl', 'q5_0', 'q5_1'] as const;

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
  cacheTypeK: string;
  cacheTypeV: string;
  mlock?: boolean;
  noMmap?: boolean;
}

export type TurboProfiles = Record<string, TurboProfile>;

export interface TurboCheck {
  configured: boolean;
  path: string | null;
  exists: boolean;
  version: string | null;
  modelsDir: string;
  modelsDirExists: boolean;
  port: number;
  idleMinutes: number;
}

export interface TurboStatus {
  configured: boolean;
  state: 'stopped' | 'starting' | 'ready' | 'stopping' | 'crashed';
  alias: string | null;
  pid: number | null;
  uptimeS: number | null;
  error: string | null;
  log: string[];
}

export const ALIAS_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const TUNER_ALIAS = 'tuner-tmp';

export const DEFAULT_PROFILE: TurboProfile = {
  ollamaModel: '',
  nGpuLayers: 99,
  ctxSize: 8192,
  flashAttn: true,
  cacheTypeK: 'q8_0',
  cacheTypeV: 'q8_0',
};

const profileUrl = (alias: string): string => `/admin/turbo/profiles/${encodeURIComponent(alias)}`;

export const turboCheck = (signal?: AbortSignal): Promise<TurboCheck> => apiJson('/admin/turbo/check', undefined, signal);
export const turboStatus = (signal?: AbortSignal): Promise<TurboStatus> => apiJson('/admin/turbo/status', undefined, signal);
export const turboProfiles = (signal?: AbortSignal): Promise<TurboProfiles> => apiJson('/admin/turbo/profiles', undefined, signal);
export const saveTurboProfile = (alias: string, profile: TurboProfile): Promise<TurboProfile> => apiJson(profileUrl(alias), jsonInit('PUT', profile));
export const startTurbo = (alias: string, signal?: AbortSignal): Promise<TurboStatus> => postJson(`/admin/turbo/start/${encodeURIComponent(alias)}`, {}, signal);
export const stopTurbo = (): Promise<TurboStatus> => postJson('/admin/turbo/stop', {});

export async function deleteTurboProfile(alias: string): Promise<void> {
  await apiFetch(profileUrl(alias), { method: 'DELETE' });
}
