import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { TurboConfig } from '../config.js';
import { TurboManager } from './manager.js';
import type { ProfileStore, TurboProfile } from './profiles.js';

const HEX = 'c'.repeat(64);
const PROFILE: TurboProfile = { ollamaModel: 'fake', nGpuLayers: 0, ctxSize: 512, flashAttn: false, cacheTypeK: 'f16', cacheTypeV: 'f16' };
const OLLAMA_URL = 'http://127.0.0.1:1'; // Nothing listens here, so the unload step finds no models.

// The alias picks the behavior: "ok" serves /health, "crash" exits, "never" runs without a server.
const FAKE_SERVER = `#!/usr/bin/env node
const http = require('node:http');
const args = process.argv.slice(2);
const value = (flag) => args[args.indexOf(flag) + 1];
const mode = value('--alias').replace('turbo/', '');
if (mode.startsWith('crash')) setTimeout(() => process.exit(3), 100);
else if (mode.startsWith('never')) setInterval(() => undefined, 1000);
else http.createServer((req, res) => { res.statusCode = req.url === '/health' ? 200 : 404; res.end('{}'); }).listen(Number(value('--port')), '127.0.0.1');
`;

let dir = '';
let fakeServer = '';
let nextPort = 18_400 + Math.floor(Math.random() * 500);
const managers: TurboManager[] = [];

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'turbo-manager-'));
  fakeServer = path.join(dir, 'fake-llama-server.cjs');
  writeFileSync(fakeServer, FAKE_SERVER);
  chmodSync(fakeServer, 0o755);
  const manifest = path.join(dir, 'models', 'manifests', 'registry.ollama.ai', 'library', 'fake', 'latest');
  mkdirSync(path.dirname(manifest), { recursive: true });
  writeFileSync(manifest, JSON.stringify({ layers: [{ mediaType: 'application/vnd.ollama.image.model', digest: `sha256:${HEX}` }] }));
  mkdirSync(path.join(dir, 'models', 'blobs'));
  writeFileSync(path.join(dir, 'models', 'blobs', `sha256-${HEX}`), 'gguf');
});

afterEach(async () => {
  await Promise.all(managers.splice(0).map((manager) => manager.stop()));
});

function create(overrides: Partial<TurboConfig> = {}): { manager: TurboManager; config: TurboConfig } {
  const config: TurboConfig = {
    serverPath: fakeServer,
    port: (nextPort += 1),
    idleMinutes: 10,
    startTimeoutS: 5,
    modelsDir: path.join(dir, 'models'),
    ...overrides,
  };
  const profiles = { get: () => PROFILE } as unknown as ProfileStore;
  const manager = new TurboManager(config, profiles, OLLAMA_URL);
  managers.push(manager);
  return { manager, config };
}

describe('TurboManager', () => {
  it('starts the server and reports ready', async () => {
    const { manager } = create();
    await manager.ensure('ok');
    expect(manager.status()).toMatchObject({ state: 'ready', alias: 'ok' });
    expect(manager.status().pid).not.toBeNull();
  });

  it('fails fast when the server file does not exist, then works again', async () => {
    const missing = path.join(dir, 'missing-llama-server');
    const { manager, config } = create({ serverPath: missing });
    const startedAt = Date.now();
    await expect(manager.ensure('ok')).rejects.toThrow(`llama-server not found at ${missing}`);
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(manager.status()).toMatchObject({ state: 'crashed', pid: null });

    config.serverPath = fakeServer;
    await manager.ensure('ok', true);
    expect(manager.status().state).toBe('ready');
  });

  it('does not block stop() after a spawn failure', async () => {
    const { manager } = create({ serverPath: path.join(dir, 'missing-llama-server') });
    await expect(manager.ensure('ok')).rejects.toThrow();
    await manager.stop();
    await manager.stopIfRunning();
  });

  it('reports a crash while starting', async () => {
    const { manager } = create();
    await expect(manager.ensure('crash')).rejects.toThrow(/stopped while it started/);
    expect(manager.status().state).toBe('crashed');
    expect(manager.status().error).toContain('code 3');
  });

  it('refuses a new start during the crash cooldown unless it is ignored', async () => {
    const { manager } = create();
    await expect(manager.ensure('crash')).rejects.toThrow();
    await expect(manager.ensure('ok')).rejects.toThrow(/crashed a moment ago/);
    await manager.ensure('ok', true);
    expect(manager.status().state).toBe('ready');
  });

  it('times out when the server never answers /health, and stops it', async () => {
    const { manager } = create({ startTimeoutS: 0.7 });
    await expect(manager.ensure('never')).rejects.toThrow(/did not become ready/);
    expect(manager.status()).toMatchObject({ state: 'stopped', pid: null });
  });

  it('stops a server that is still starting', async () => {
    const { manager } = create();
    const starting = manager.ensure('ok');
    const stopping = manager.stop();
    await starting;
    await stopping;
    expect(manager.status()).toMatchObject({ state: 'stopped', pid: null });
  });

  it('stopIfRunning waits for a queued start and then stops it', async () => {
    const { manager } = create();
    const starting = manager.ensure('ok');
    await manager.stopIfRunning();
    await starting;
    expect(manager.status().state).toBe('stopped');
  });

  it('switches to another alias with a new process', async () => {
    const { manager } = create();
    await manager.ensure('ok');
    const firstPid = manager.status().pid;
    await manager.ensure('ok2');
    expect(manager.status()).toMatchObject({ state: 'ready', alias: 'ok2' });
    expect(manager.status().pid).not.toBe(firstPid);
  });

  it('keeps the same process for the same alias', async () => {
    const { manager } = create();
    await manager.ensure('ok');
    const pid = manager.status().pid;
    await manager.ensure('ok');
    expect(manager.status().pid).toBe(pid);
  });

  it('stops after the idle time, but not while a request runs', async () => {
    const { manager } = create({ idleMinutes: 0.0025 }); // 150 ms
    await manager.ensure('ok');
    const release = manager.begin();
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(manager.status().state).toBe('ready');
    release();
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(manager.status().state).toBe('stopped');
  });
});
