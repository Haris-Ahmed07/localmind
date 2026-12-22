import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, defaultModelsDir, loadConfig, loadUsageConfig } from './config.js';

const root = path.resolve('/project');

describe('loadConfig', () => {
  it('uses defaults', () => {
    expect(loadConfig({ OLLAMA_MODELS: '/models' }, root)).toEqual({
      host: '0.0.0.0', port: 3000, ollamaUrl: 'http://127.0.0.1:11434', apiKey: null,
      corsOrigins: '*', dataDir: path.join(root, 'data'),
      turbo: { serverPath: null, port: 11435, idleMinutes: 10, startTimeoutS: 180, modelsDir: path.resolve('/models') },
      search: { provider: 'auto', searxngUrl: null, braveApiKey: null },
    });
  });

  it('reads values', () => {
    const config = loadConfig({ PORT: '3077', API_KEY: ' k ', OLLAMA_URL: 'http://h:1/', CORS_ORIGIN: 'http://a, http://b' }, root);
    expect(config).toMatchObject({ port: 3077, apiKey: 'k', ollamaUrl: 'http://h:1', corsOrigins: ['http://a', 'http://b'] });
  });

  it('fails clearly on bad values', () => {
    expect(() => loadConfig({ PORT: 'abc' }, root)).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: '70000' }, root)).toThrow(/PORT/);
    expect(() => loadConfig({ OLLAMA_URL: 'ftp://x' }, root)).toThrow(/OLLAMA_URL/);
    expect(() => loadConfig({ OLLAMA_URL: 'nope' }, root)).toThrow(/OLLAMA_URL/);
  });

  it('reads and validates the web search settings', () => {
    expect(loadConfig({ SEARXNG_URL: 'http://localhost:8080/', BRAVE_API_KEY: ' k ' }, root).search).toEqual({ provider: 'auto', searxngUrl: 'http://localhost:8080', braveApiKey: 'k' });
    expect(loadConfig({ WEB_SEARCH_PROVIDER: ' DuckDuckGo ' }, root).search.provider).toBe('duckduckgo');
    expect(() => loadConfig({ SEARXNG_URL: 'ftp://x' }, root)).toThrow(/SEARXNG_URL/);
    expect(() => loadConfig({ WEB_SEARCH_PROVIDER: 'bing' }, root)).toThrow(/WEB_SEARCH_PROVIDER/);
  });

  it('reads and validates the turbo settings', () => {
    const turbo = loadConfig({ LLAMACPP_SERVER_PATH: '/opt/llama-server', TURBO_PORT: '12000', TURBO_IDLE_MINUTES: '2', OLLAMA_MODELS: '/m' }, root).turbo;
    expect(turbo).toMatchObject({ serverPath: path.resolve('/opt/llama-server'), port: 12000, idleMinutes: 2 });
    expect(() => loadConfig({ TURBO_PORT: '0' }, root)).toThrow(/TURBO_PORT/);
    expect(() => loadConfig({ TURBO_IDLE_MINUTES: 'x' }, root)).toThrow(/TURBO_IDLE_MINUTES/);
  });
});

describe('loadUsageConfig', () => {
  it('keeps 365 days by default and validates USAGE_KEEP_DAYS', () => {
    expect(loadUsageConfig({})).toEqual({ keepDays: 365 });
    expect(loadUsageConfig({ USAGE_KEEP_DAYS: '30' })).toEqual({ keepDays: 30 });
    expect(() => loadUsageConfig({ USAGE_KEEP_DAYS: '0' })).toThrow(/USAGE_KEEP_DAYS/);
    expect(() => loadUsageConfig({ USAGE_KEEP_DAYS: 'x' })).toThrow(/USAGE_KEEP_DAYS/);
  });
});

describe('defaultModelsDir', () => {
  it('uses the user folder on Windows', () => {
    expect(defaultModelsDir('win32', 'C:\\Users\\a', () => false)).toBe(path.join('C:\\Users\\a', '.ollama', 'models'));
  });

  it('finds the snap folder on Linux when the home folder has none', () => {
    const snap = '/var/snap/ollama/common/models';
    expect(defaultModelsDir('linux', '/home/a', (dir) => dir === snap)).toBe(snap);
    expect(defaultModelsDir('linux', '/home/a', () => false)).toBe(path.join('/home/a', '.ollama', 'models'));
  });
});

describe('models folder default', () => {
  const project = path.resolve('/project');
  const projectManifests = path.join(project, 'models', 'manifests');

  it('prefers <project>/models when it has a manifests folder', () => {
    expect(defaultModelsDir('linux', '/home/a', (dir) => dir === projectManifests, project)).toBe(path.join(project, 'models'));
    expect(defaultModelsDir('win32', 'C:\\Users\\a', (dir) => dir === projectManifests, project)).toBe(path.join(project, 'models'));
  });

  it('uses the OS default when the project folder has no manifests', () => {
    expect(defaultModelsDir('win32', 'C:\\Users\\a', () => false, project)).toBe(path.join('C:\\Users\\a', '.ollama', 'models'));
  });

  it('lets OLLAMA_MODELS win over the project folder', () => {
    expect(loadConfig({ OLLAMA_MODELS: '/elsewhere' }, project).turbo.modelsDir).toBe(path.resolve('/elsewhere'));
  });
});
