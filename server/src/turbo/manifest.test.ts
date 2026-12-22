import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseModelName, resolveOllamaModel } from './manifest.js';

const HEX = 'a'.repeat(64);
const HEX_PROJ = 'b'.repeat(64);

function fixture(manifestPath: string[], layers: unknown[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'ollama-models-'));
  const manifest = path.join(dir, 'manifests', ...manifestPath);
  mkdirSync(path.dirname(manifest), { recursive: true });
  writeFileSync(manifest, JSON.stringify({ layers }));
  mkdirSync(path.join(dir, 'blobs'));
  writeFileSync(path.join(dir, 'blobs', `sha256-${HEX}`), 'x'.repeat(10));
  return dir;
}

const modelLayer = { mediaType: 'application/vnd.ollama.image.model', digest: `sha256:${HEX}` };

describe('parseModelName', () => {
  it('uses the library namespace and the latest tag by default', () => {
    expect(parseModelName('qwen3')).toEqual({ registry: 'registry.ollama.ai', namespace: 'library', name: 'qwen3', tag: 'latest' });
    expect(parseModelName('user/model:7b')).toMatchObject({ namespace: 'user', name: 'model', tag: '7b' });
    expect(parseModelName('hf.co/org/name:q4')).toMatchObject({ registry: 'hf.co', namespace: 'org', name: 'name', tag: 'q4' });
  });

  it('rejects bad names', () => {
    for (const bad of ['../etc/passwd', 'a/../b', 'a//b', '/abs', 'a:b:c', 'a b', '', 'a/b/c/d', '.hidden', 'x\\y']) {
      expect(() => parseModelName(bad)).toThrow();
    }
  });
});

describe('resolveOllamaModel', () => {
  it('resolves the default namespace and tag', async () => {
    const dir = fixture(['registry.ollama.ai', 'library', 'qwen3', 'latest'], [modelLayer]);
    const result = await resolveOllamaModel(dir, 'qwen3');
    expect(result.modelPath).toBe(path.join(dir, 'blobs', `sha256-${HEX}`));
    expect(result.sizeBytes).toBe(10);
    expect(result.mmprojPath).toBeNull();
  });

  it('resolves a namespaced model with a tag and a projector', async () => {
    const projector = { mediaType: 'application/vnd.ollama.image.projector', digest: `sha256:${HEX_PROJ}` };
    const dir = fixture(['registry.ollama.ai', 'someone', 'vision', '7b'], [modelLayer, projector]);
    const result = await resolveOllamaModel(dir, 'someone/vision:7b');
    expect(result.mmprojPath).toBe(path.join(dir, 'blobs', `sha256-${HEX_PROJ}`));
  });

  it('answers 404 for a missing model and rejects traversal', async () => {
    const dir = fixture(['registry.ollama.ai', 'library', 'qwen3', 'latest'], [modelLayer]);
    await expect(resolveOllamaModel(dir, 'nothere:1b')).rejects.toMatchObject({ status: 404 });
    await expect(resolveOllamaModel(dir, '../../etc/passwd')).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a manifest with a bad digest', async () => {
    const dir = fixture(['registry.ollama.ai', 'library', 'evil', 'latest'], [{ mediaType: modelLayer.mediaType, digest: 'sha256:../../../etc/passwd' }]);
    await expect(resolveOllamaModel(dir, 'evil')).rejects.toBeTruthy();
  });
});
