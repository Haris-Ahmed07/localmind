import { describe, expect, it } from 'vitest';
import type { TurboProfile } from '../../lib/turboApi.js';
import { isActiveAlias, profileChips, stateTone, tunerSteps } from './turboView.js';

const profile: TurboProfile = { ollamaModel: 'm', nGpuLayers: 99, ctxSize: 8192, flashAttn: true, cacheTypeK: 'q8_0', cacheTypeV: 'q8_0' };

describe('tunerSteps', () => {
  it('marks every step pending before a run', () => {
    expect(tunerSteps(null, []).map((s) => s.status)).toEqual(['pending', 'pending', 'pending']);
  });
  it('marks earlier phases done and the running one active', () => {
    expect(tunerSteps('margin', ['search', 'margin']).map((s) => s.status)).toEqual(['done', 'active', 'pending']);
  });
  it('marks all phases that ran as done when idle', () => {
    expect(tunerSteps(null, ['search', 'margin', 'threads']).map((s) => s.status)).toEqual(['done', 'done', 'done']);
  });
});

describe('profileChips', () => {
  it('describes the moe mode and optional values', () => {
    expect(profileChips(profile)).toEqual(['ngl 99', 'ctx 8192', 'No MoE offload', 'threads auto', 'Flash attention']);
    expect(profileChips({ ...profile, nCpuMoe: 20, threads: 6, flashAttn: false })).toEqual(['ngl 99', 'ctx 8192', 'n-cpu-moe 20', 'threads 6']);
    expect(profileChips({ ...profile, cpuMoe: true })[2]).toBe('All experts in RAM');
  });
});

describe('state helpers', () => {
  it('maps states to tones', () => {
    expect(stateTone('ready')).toBe('success');
    expect(stateTone('crashed')).toBe('danger');
    expect(stateTone('stopped')).toBe('neutral');
    expect(stateTone(undefined)).toBe('neutral');
  });
  it('finds the active alias', () => {
    expect(isActiveAlias({ alias: 'a', state: 'ready' }, 'a')).toBe(true);
    expect(isActiveAlias({ alias: 'a', state: 'stopped' }, 'a')).toBe(false);
    expect(isActiveAlias(null, 'a')).toBe(false);
  });
});
