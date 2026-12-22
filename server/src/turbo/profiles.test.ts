import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProfileStore, validateAlias, validateProfile } from './profiles.js';

describe('validateProfile', () => {
  it('fills the defaults', () => {
    expect(validateProfile({ ollamaModel: 'qwen3:4b' })).toEqual({
      ollamaModel: 'qwen3:4b', nGpuLayers: 99, ctxSize: 8192, flashAttn: true, cacheTypeK: 'q8_0', cacheTypeV: 'q8_0',
    });
  });

  it('rejects unknown keys, bad values and free-form args', () => {
    expect(() => validateProfile({ ollamaModel: 'x', extraArgs: '--evil' })).toThrow(/Unknown profile key/);
    expect(() => validateProfile({ ollamaModel: 'x', ctxSize: 'big' })).toThrow();
    expect(() => validateProfile({ ollamaModel: 'x', nGpuLayers: -1 })).toThrow();
    expect(() => validateProfile({ ollamaModel: 'x', cacheTypeK: 'q9' })).toThrow();
    expect(() => validateProfile({ ollamaModel: '../x' })).toThrow();
    expect(() => validateProfile({})).toThrow();
  });

  it('needs flash attention for a quantized V cache', () => {
    expect(() => validateProfile({ ollamaModel: 'x', flashAttn: false })).toThrow(/flash attention/);
    expect(validateProfile({ ollamaModel: 'x', flashAttn: false, cacheTypeV: 'f16' }).flashAttn).toBe(false);
  });
});

describe('validateAlias', () => {
  it('follows the alias pattern', () => {
    expect(validateAlias('qwen3-moe.v1')).toBe('qwen3-moe.v1');
    for (const bad of ['', 'Upper', '-x', 'a/b', 'a b', 'x'.repeat(65)]) expect(() => validateAlias(bad)).toThrow();
  });
});

describe('ProfileStore', () => {
  it('saves atomically, reloads and removes', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'turbo-')), 'turbo.json');
    const store = new ProfileStore(file);
    await store.set('a', validateProfile({ ollamaModel: 'qwen3:4b' }));
    expect(new ProfileStore(file).get('a')?.ollamaModel).toBe('qwen3:4b');
    expect(await store.remove('a')).toBe(true);
    expect(await store.remove('a')).toBe(false);
  });
});
