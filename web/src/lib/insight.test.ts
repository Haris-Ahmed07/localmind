import { describe, expect, it } from 'vitest';
import { gpuShare, moeLabel, parseModelInsight } from './insight.js';

describe('parseModelInsight', () => {
  it('reads values by key suffix', () => {
    const insight = parseModelInsight({
      'qwen3moe.block_count': 48,
      'qwen3moe.context_length': 40960,
      'qwen3moe.expert_count': 128,
      'qwen3moe.expert_used_count': 8,
      'general.name': 'x',
    });
    expect(insight).toEqual({ blockCount: 48, contextLength: 40960, expertCount: 128, expertUsedCount: 8 });
    expect(moeLabel(insight)).toBe('128 experts, 8 active');
  });

  it('shows no MoE badge for dense models', () => {
    const insight = parseModelInsight({ 'qwen3.block_count': 36 });
    expect(insight.expertCount).toBeNull();
    expect(moeLabel(insight)).toBeNull();
    expect(parseModelInsight(undefined).blockCount).toBeNull();
  });
});

describe('gpuShare', () => {
  it('labels the CPU/GPU split', () => {
    expect(gpuShare(100, 100)).toEqual({ percent: 100, label: '100% GPU' });
    expect(gpuShare(100, 60)).toEqual({ percent: 60, label: 'partial offload' });
    expect(gpuShare(100, 0)).toEqual({ percent: 0, label: 'CPU only' });
  });
});
