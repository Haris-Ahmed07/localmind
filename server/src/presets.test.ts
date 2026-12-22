import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyNativePreset,
  applyOpenAiPreset,
  applyPresetForPath,
  mergePresets,
  PresetStore,
  PresetValidationError,
  validatePreset,
} from './presets.js';

const preset = {
  options: { num_predict: 5, temperature: 0.3, top_k: 20, stop: ['x'], seed: 7 },
  keep_alive: '10m',
  system: 'Be brief.',
  think: false,
};

describe('native preset merge', () => {
  it('fills missing keys', () => {
    const result = applyNativePreset('generate', { model: 'm', prompt: 'hi' }, preset);
    expect(result).toMatchObject({ keep_alive: '10m', system: 'Be brief.', think: false, options: preset.options });
  });

  it('keeps client values, also inside options', () => {
    const body = { model: 'm', prompt: 'hi', keep_alive: 0, think: true, options: { temperature: 1 } };
    const result = applyNativePreset('generate', body, preset);
    expect(result.keep_alive).toBe(0);
    expect(result.think).toBe(true);
    expect(result.options).toEqual({ ...preset.options, temperature: 1 });
  });

  it('adds the system text as first chat message only when none exists', () => {
    const messages = [{ role: 'user', content: 'hi' }];
    expect(applyNativePreset('chat', { messages }, preset).messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      ...messages,
    ]);
    const own = [{ role: 'system', content: 'mine' }, ...messages];
    expect(applyNativePreset('chat', { messages: own }, preset).messages).toEqual(own);
  });

  it('applies only options and keep_alive on embed', () => {
    const result = applyNativePreset('embed', { input: 'a' }, preset);
    expect(result).toEqual({ input: 'a', options: preset.options, keep_alive: '10m' });
  });

  it('does not change the input object', () => {
    const body = { model: 'm', options: { top_k: 1 } };
    applyNativePreset('chat', body, preset);
    expect(body).toEqual({ model: 'm', options: { top_k: 1 } });
  });
});

describe('OpenAI preset mapping', () => {
  it('maps temperature, seed, stop and num_predict to max_tokens', () => {
    const result = applyOpenAiPreset({ model: 'm', messages: [] }, preset);
    expect(result).toEqual({ model: 'm', messages: [], temperature: 0.3, seed: 7, stop: ['x'], max_tokens: 5 });
  });

  it('keeps client values and skips keys without an OpenAI name', () => {
    const result = applyOpenAiPreset({ max_tokens: 99 }, preset);
    expect(result.max_tokens).toBe(99);
    expect(result).not.toHaveProperty('top_k');
    expect(result).not.toHaveProperty('keep_alive');
  });

  it('is chosen by path', () => {
    expect(applyPresetForPath('/v1/chat/completions', {}, preset)).toHaveProperty('max_tokens', 5);
    expect(applyPresetForPath('/api/tags', {}, preset)).toEqual({});
  });
});

describe('global preset', () => {
  it('model preset wins over the global preset, options merge by key', () => {
    const merged = mergePresets(
      { options: { temperature: 0.7, top_k: 40 }, keep_alive: '5m', think: false },
      { options: { temperature: 0.1 }, keep_alive: '1h' },
    );
    expect(merged).toEqual({ options: { temperature: 0.1, top_k: 40 }, keep_alive: '1h', think: false });
  });

  it('resolves client > model > "*" through the store', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'presets-')), 'presets.json');
    const store = new PresetStore(file);
    await store.set('*', { options: { num_ctx: 8192, temperature: 0.7 } });
    await store.set('m', { options: { temperature: 0.2 } });
    const resolved = store.resolve('m');
    expect(resolved?.options).toEqual({ num_ctx: 8192, temperature: 0.2 });
    const body = applyNativePreset('chat', { options: { num_ctx: 2048 } }, resolved ?? {});
    expect(body.options).toEqual({ num_ctx: 2048, temperature: 0.2 });
    expect(store.resolve('other')?.options).toEqual({ num_ctx: 8192, temperature: 0.7 });
    expect(store.resolve(null)?.options).toEqual({ num_ctx: 8192, temperature: 0.7 });
  });
});

describe('preset validation and store', () => {
  it('rejects bad input', () => {
    expect(() => validatePreset({ foo: 1 })).toThrow(PresetValidationError);
    expect(() => validatePreset({ think: 'yes' })).toThrow(PresetValidationError);
    expect(() => validatePreset({ options: [] })).toThrow(PresetValidationError);
    expect(() => validatePreset({ keep_alive: true })).toThrow(PresetValidationError);
  });

  it('writes, reloads and removes presets', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'presets-')), 'data', 'presets.json');
    const store = new PresetStore(file);
    await store.set('qwen3:4b', { options: { num_predict: 5 } });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'qwen3:4b': { options: { num_predict: 5 } } });
    expect(new PresetStore(file).get('qwen3:4b')).toEqual({ options: { num_predict: 5 } });
    expect(await store.remove('qwen3:4b')).toBe(true);
    expect(await store.remove('qwen3:4b')).toBe(false);
  });
});
