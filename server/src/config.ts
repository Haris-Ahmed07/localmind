import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface TurboConfig {
  /** Path to llama-server. Turbo is off when this is null. */
  serverPath: string | null;
  port: number;
  idleMinutes: number;
  startTimeoutS: number;
  modelsDir: string;
}

const SEARCH_PROVIDERS = ['auto', 'duckduckgo', 'searxng', 'brave'] as const;
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];

export interface SearchConfig {
  /** auto: SearXNG, then Brave, then DuckDuckGo. */
  provider: SearchProvider;
  /** SearXNG base URL. */
  searxngUrl: string | null;
  braveApiKey: string | null;
}

export interface Config {
  host: string;
  port: number;
  ollamaUrl: string;
  apiKey: string | null;
  corsOrigins: string[] | '*';
  dataDir: string;
  turbo: TurboConfig;
  search: SearchConfig;
}

export class ConfigError extends Error {}

type Env = Record<string, string | undefined>;

function parsePort(raw: string): number {
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ConfigError(`PORT must be an integer from 1 to 65535. Got "${raw}".`);
  }
  return port;
}

function parseHttpUrl(name: string, raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ConfigError(`${name} is not a valid URL. Got "${raw}".`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ConfigError(`${name} must start with http:// or https://. Got "${raw}".`);
  }
  return raw.replace(/\/+$/, '');
}

const parseOllamaUrl = (raw: string): string => parseHttpUrl('OLLAMA_URL', raw);

function parseCorsOrigins(raw: string): string[] | '*' {
  const origins = raw.split(',').map((item) => item.trim()).filter(Boolean);
  if (origins.length === 0) throw new ConfigError('CORS_ORIGIN must not be empty.');
  return origins.includes('*') ? '*' : origins;
}

function parsePositiveInt(name: string, raw: string, fallback: number, max: number): number {
  const value = raw === '' ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > max) throw new ConfigError(`${name} must be an integer from 1 to ${max}. Got "${raw}".`);
  return value;
}

/** Ollama keeps its models in different places. The project folder comes first, then the first OS folder that exists. */
export function defaultModelsDir(platform: NodeJS.Platform, home: string, exists: (dir: string) => boolean, projectRoot?: string): string {
  // setup-models-folder.bat moves the models to <project>/models. Once it has manifests, that folder wins.
  const inProject = projectRoot === undefined ? null : path.join(projectRoot, 'models');
  if (inProject !== null && exists(path.join(inProject, 'manifests'))) return inProject;
  const standard = path.join(home, '.ollama', 'models');
  if (platform === 'win32') return standard;
  const candidates = [standard, '/var/snap/ollama/common/models', '/usr/share/ollama/.ollama/models'];
  return candidates.find(exists) ?? standard;
}

function loadTurboConfig(env: Env, projectRoot: string): TurboConfig {
  const serverPath = (env.LLAMACPP_SERVER_PATH ?? '').trim();
  const models = (env.OLLAMA_MODELS ?? '').trim();
  return {
    serverPath: serverPath === '' ? null : path.resolve(projectRoot, serverPath),
    port: parsePositiveInt('TURBO_PORT', (env.TURBO_PORT ?? '').trim(), 11435, 65535),
    idleMinutes: parsePositiveInt('TURBO_IDLE_MINUTES', (env.TURBO_IDLE_MINUTES ?? '').trim(), 10, 24 * 60),
    startTimeoutS: parsePositiveInt('TURBO_START_TIMEOUT_S', (env.TURBO_START_TIMEOUT_S ?? '').trim(), 180, 3600),
    modelsDir: models === '' ? defaultModelsDir(process.platform, os.homedir(), existsSync, projectRoot) : path.resolve(projectRoot, models),
  };
}

function loadSearchConfig(env: Env): SearchConfig {
  const searxng = (env.SEARXNG_URL ?? '').trim();
  const brave = (env.BRAVE_API_KEY ?? '').trim();
  const provider = (env.WEB_SEARCH_PROVIDER ?? '').trim().toLowerCase() || 'auto';
  if (!SEARCH_PROVIDERS.some((name) => name === provider)) throw new ConfigError(`WEB_SEARCH_PROVIDER must be one of: ${SEARCH_PROVIDERS.join(', ')}`);
  return {
    provider: provider as SearchProvider,
    searxngUrl: searxng === '' ? null : parseHttpUrl('SEARXNG_URL', searxng),
    braveApiKey: brave === '' ? null : brave,
  };
}

/** Relative paths start at the project folder, so the result does not depend on the shell folder. */
export function loadConfig(env: Env, projectRoot: string): Config {
  const host = (env.HOST ?? '').trim() || '0.0.0.0';
  const apiKey = (env.API_KEY ?? '').trim();
  return {
    host,
    port: parsePort((env.PORT ?? '').trim() || '3000'),
    ollamaUrl: parseOllamaUrl((env.OLLAMA_URL ?? '').trim() || 'http://127.0.0.1:11434'),
    apiKey: apiKey === '' ? null : apiKey,
    corsOrigins: parseCorsOrigins((env.CORS_ORIGIN ?? '').trim() || '*'),
    dataDir: path.resolve(projectRoot, (env.DATA_DIR ?? '').trim() || './data'),
    turbo: loadTurboConfig(env, projectRoot),
    search: loadSearchConfig(env),
  };
}

export interface BackupConfig {
  dir: string;
  auto: boolean;
  keep: number;
  /** Cap for a backup and for an upload. fflate writes zip32, so the top is just under 4 GB. */
  maxMb: number;
}

const MAX_BACKUP_MB = 4000;

function parseBool(name: string, raw: string, fallback: boolean): boolean {
  const value = raw.toLowerCase();
  if (value === '') return fallback;
  if (['true', '1', 'yes', 'on'].includes(value)) return true;
  if (['false', '0', 'no', 'off'].includes(value)) return false;
  throw new ConfigError(`${name} must be true or false. Got "${raw}".`);
}

/** BACKUP_DIR, BACKUP_AUTO, BACKUP_KEEP and BACKUP_MAX_MB. */
export function loadBackupConfig(env: Env, projectRoot: string): BackupConfig {
  return {
    dir: path.resolve(projectRoot, (env.BACKUP_DIR ?? '').trim() || './backups'),
    auto: parseBool('BACKUP_AUTO', (env.BACKUP_AUTO ?? '').trim(), true),
    keep: parsePositiveInt('BACKUP_KEEP', (env.BACKUP_KEEP ?? '').trim(), 7, 1000),
    maxMb: parsePositiveInt('BACKUP_MAX_MB', (env.BACKUP_MAX_MB ?? '').trim(), 2048, MAX_BACKUP_MB),
  };
}

export interface UsageConfig {
  /** Day files older than this are deleted. */
  keepDays: number;
}

/** USAGE_KEEP_DAYS. */
export function loadUsageConfig(env: Env): UsageConfig {
  return { keepDays: parsePositiveInt('USAGE_KEEP_DAYS', (env.USAGE_KEEP_DAYS ?? '').trim(), 365, 3650) };
}

export interface VoiceConfig {
  /** Path to whisper-server. Speech to text is off when this or the model is null. */
  whisperServerPath: string | null;
  whisperModelPath: string | null;
  whisperPort: number;
  whisperIdleMinutes: number;
  /** false (default) runs whisper on the CPU, so the LLM keeps the VRAM. */
  whisperUseGpu: boolean;
  /** A language code such as "en" or "ur", or "auto". */
  whisperLanguage: string;
  /** Path to the piper program. Text to speech is off when this or the voice is null. */
  piperPath: string | null;
  piperVoicePath: string | null;
}

const LANGUAGE_PATTERN = /^(auto|[a-z]{2,3})$/;

function optionalPath(env: Env, name: string, projectRoot: string): string | null {
  const value = (env[name] ?? '').trim();
  return value === '' ? null : path.resolve(projectRoot, value);
}

/** WHISPER_SERVER_PATH, WHISPER_MODEL_PATH, WHISPER_PORT, WHISPER_IDLE_MINUTES, WHISPER_USE_GPU, WHISPER_LANGUAGE, PIPER_PATH and PIPER_VOICE_PATH. */
export function loadVoiceConfig(env: Env, projectRoot: string): VoiceConfig {
  const language = (env.WHISPER_LANGUAGE ?? '').trim().toLowerCase() || 'auto';
  if (!LANGUAGE_PATTERN.test(language)) throw new ConfigError(`WHISPER_LANGUAGE must be "auto" or a language code such as "en". Got "${language}".`);
  return {
    whisperServerPath: optionalPath(env, 'WHISPER_SERVER_PATH', projectRoot),
    whisperModelPath: optionalPath(env, 'WHISPER_MODEL_PATH', projectRoot),
    whisperPort: parsePositiveInt('WHISPER_PORT', (env.WHISPER_PORT ?? '').trim(), 11436, 65535),
    whisperIdleMinutes: parsePositiveInt('WHISPER_IDLE_MINUTES', (env.WHISPER_IDLE_MINUTES ?? '').trim(), 5, 24 * 60),
    whisperUseGpu: parseBool('WHISPER_USE_GPU', (env.WHISPER_USE_GPU ?? '').trim(), false),
    whisperLanguage: language,
    piperPath: optionalPath(env, 'PIPER_PATH', projectRoot),
    piperVoicePath: optionalPath(env, 'PIPER_VOICE_PATH', projectRoot),
  };
}

export interface HttpsConfig {
  /** The HTTPS server is off when this is null. */
  port: number | null;
  /** Folder for the local CA, its key and the server certificate. */
  dir: string;
}

const DEFAULT_HTTPS_PORT = 3443;

/** HTTPS_PORT (default 3443; "off" turns it off). The certificate folder is `<dataDir>/tls`. */
export function loadHttpsConfig(env: Env, dataDir: string, httpPort: number): HttpsConfig {
  const raw = (env.HTTPS_PORT ?? '').trim().toLowerCase();
  const dir = path.join(dataDir, 'tls');
  if (raw === 'off' || raw === '0') return { port: null, dir };
  const port = raw === '' ? DEFAULT_HTTPS_PORT : Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ConfigError(`HTTPS_PORT must be an integer from 1 to 65535, or "off". Got "${raw}".`);
  if (port === httpPort) throw new ConfigError('HTTPS_PORT must differ from PORT.');
  return { port, dir };
}
