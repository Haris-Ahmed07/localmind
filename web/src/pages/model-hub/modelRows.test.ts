import { describe, expect, it } from 'vitest';
import type { PsModel, TagModel } from '../../lib/types.js';
import { describeCapabilities, isVirtualModel, splitModels, virtualInfo } from './modelRows.js';

const tag = (name: string, family?: string): TagModel => ({
  name, size: 1000, modified_at: '2025-01-01T00:00:00Z', details: family ? { family, parameter_size: '8B', quantization_level: 'Q4_K_M' } : undefined,
});

describe('isVirtualModel', () => {
  it('detects the router and turbo models by name or family', () => {
    expect(isVirtualModel(tag('router/auto'))).toBe(true);
    expect(isVirtualModel(tag('turbo/moe'))).toBe(true);
    expect(isVirtualModel(tag('anything', 'turbo'))).toBe(true);
    expect(isVirtualModel(tag('qwen3:8b', 'qwen3'))).toBe(false);
  });
});

describe('describeCapabilities', () => {
  it('maps the capability list to flags', () => {
    expect(describeCapabilities({ capabilities: ['completion', 'vision', 'tools'] })).toEqual({ thinking: false, vision: true, tools: true, embedding: false });
    expect(describeCapabilities({})).toEqual({ thinking: false, vision: false, tools: false, embedding: false });
  });
});

describe('splitModels', () => {
  const loaded: PsModel[] = [{ name: 'b:1', size: 100, size_vram: 50 }];

  it('separates virtual models, sorts by name and joins the loaded state', () => {
    const { real, virtual } = splitModels([tag('turbo/x', 'turbo'), tag('b:1', 'qwen3'), tag('a:1', 'qwen3'), tag('router/auto', 'router')], loaded, {});
    expect(real.map((row) => row.name)).toEqual(['a:1', 'b:1']);
    expect(virtual.map((row) => row.name)).toEqual(['router/auto', 'turbo/x']);
    expect(real[1]?.share).toEqual({ percent: 50, label: 'partial offload' });
    expect(real[0]?.loaded).toBeNull();
    expect(real[0]?.caps).toBeNull();
  });
});

describe('virtualInfo', () => {
  it('describes the router and turbo profiles', () => {
    expect(virtualInfo('router/auto').kind).toBe('Router');
    expect(virtualInfo('turbo/moe').kind).toBe('Turbo profile');
  });
});
