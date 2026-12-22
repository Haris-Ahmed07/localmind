import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { manifestPathOf, readModelsDir } from './modelsDir.js';
import { groupOfPath } from './backup/groups.js';
import { validateEntryPath } from './backup/manifest.js';

const root = (): string => mkdtempSync(path.join(tmpdir(), 'models-'));

function addManifest(dir: string, name: string): void {
  const file = manifestPathOf(dir, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, '{}');
}

describe('manifest paths', () => {
  const dir = path.join('/m');
  it('maps model names to manifest files', () => {
    expect(manifestPathOf(dir, 'qwen3:4b')).toBe(path.join(dir, 'manifests', 'registry.ollama.ai', 'library', 'qwen3', '4b'));
    expect(manifestPathOf(dir, 'phi4-mini')).toBe(path.join(dir, 'manifests', 'registry.ollama.ai', 'library', 'phi4-mini', 'latest'));
    expect(manifestPathOf(dir, 'user/model:q4')).toBe(path.join(dir, 'manifests', 'registry.ollama.ai', 'user', 'model', 'q4'));
    expect(manifestPathOf(dir, 'hf.co/u/r:Q4_K_M')).toBe(path.join(dir, 'manifests', 'hf.co', 'u', 'r', 'Q4_K_M'));
  });
});

describe('readModelsDir', () => {
  it('is in sync when every installed model has a manifest', async () => {
    const dir = root();
    addManifest(dir, 'qwen3:4b');
    writeFileSync(path.join(dir, 'blob'), 'x'.repeat(100));
    const info = await readModelsDir(dir, ['qwen3:4b']);
    expect(info).toMatchObject({ path: dir, exists: true, inSync: true });
    expect(info.usedBytes).toBeGreaterThanOrEqual(100);
    expect(info.freeBytes).toBeGreaterThan(0);
  });

  it('is out of sync when a model has no manifest, or the folder is missing', async () => {
    const dir = root();
    addManifest(dir, 'qwen3:4b');
    expect((await readModelsDir(dir, ['qwen3:4b', 'llama3:8b'])).inSync).toBe(false);
    const missing = await readModelsDir(path.join(dir, 'nope'), []);
    expect(missing).toMatchObject({ exists: false, inSync: false, freeBytes: null, usedBytes: null });
  });
});

describe('backups never hold models', () => {
  it('rejects every path under models/', () => {
    for (const rel of ['models/blobs/sha256-abc', 'models/manifests/registry.ollama.ai/library/qwen3/4b', 'models']) {
      expect(groupOfPath(rel)).toBeNull();
      expect(() => validateEntryPath(rel)).toThrow();
    }
  });
});
