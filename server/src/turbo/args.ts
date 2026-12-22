import type { TurboProfile } from './profiles.js';

export const TURBO_PREFIX = 'turbo/';
export const TURBO_HOST = '127.0.0.1';

export interface LaunchInput {
  alias: string;
  profile: TurboProfile;
  modelPath: string;
  mmprojPath: string | null;
  port: number;
}

/** Builds the argument list from typed fields only. There is no free-form extra argument. */
export function buildArgs({ alias, profile, modelPath, mmprojPath, port }: LaunchInput): string[] {
  const args = [
    '--model', modelPath,
    '--alias', `${TURBO_PREFIX}${alias}`,
    '--host', TURBO_HOST,
    '--port', String(port),
    '--jinja',
    '--n-gpu-layers', String(profile.nGpuLayers),
    '--ctx-size', String(profile.ctxSize),
    '--flash-attn', profile.flashAttn ? 'on' : 'off',
    '--cache-type-k', profile.cacheTypeK,
    '--cache-type-v', profile.cacheTypeV,
  ];
  if (profile.cpuMoe) args.push('--cpu-moe');
  else if (profile.nCpuMoe !== undefined) args.push('--n-cpu-moe', String(profile.nCpuMoe));
  if (profile.threads !== undefined) args.push('--threads', String(profile.threads));
  if (profile.batch !== undefined) args.push('--batch-size', String(profile.batch));
  if (profile.ubatch !== undefined) args.push('--ubatch-size', String(profile.ubatch));
  if (profile.mlock) args.push('--mlock');
  if (profile.noMmap) args.push('--no-mmap');
  if (mmprojPath !== null) args.push('--mmproj', mmprojPath);
  return args;
}

export const isTurboModel = (model: unknown): model is string => typeof model === 'string' && model.startsWith(TURBO_PREFIX);
export const aliasOf = (model: string): string => model.slice(TURBO_PREFIX.length);
