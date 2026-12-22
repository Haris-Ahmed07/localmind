import { describe, expect, it } from 'vitest';
import { aliasOf, buildArgs, isTurboModel } from './args.js';
import { validateProfile } from './profiles.js';

const base = { alias: 'moe', modelPath: '/m/blob', mmprojPath: null, port: 11435 };

describe('buildArgs', () => {
  it('builds the fixed arguments with the defaults', () => {
    const args = buildArgs({ ...base, profile: validateProfile({ ollamaModel: 'qwen3:4b' }) });
    expect(args).toEqual([
      '--model', '/m/blob', '--alias', 'turbo/moe', '--host', '127.0.0.1', '--port', '11435', '--jinja',
      '--n-gpu-layers', '99', '--ctx-size', '8192', '--flash-attn', 'on', '--cache-type-k', 'q8_0', '--cache-type-v', 'q8_0',
    ]);
  });

  it('adds the optional typed flags', () => {
    const profile = validateProfile({ ollamaModel: 'x', nCpuMoe: 20, threads: 6, batch: 1024, ubatch: 512, mlock: true, noMmap: true });
    const args = buildArgs({ ...base, mmprojPath: '/m/proj', profile });
    expect(args).toEqual(expect.arrayContaining(['--n-cpu-moe', '20', '--threads', '6', '--batch-size', '1024', '--ubatch-size', '512', '--mlock', '--no-mmap', '--mmproj', '/m/proj']));
  });

  it('prefers --cpu-moe over --n-cpu-moe', () => {
    const args = buildArgs({ ...base, profile: validateProfile({ ollamaModel: 'x', cpuMoe: true, nCpuMoe: 5 }) });
    expect(args).toContain('--cpu-moe');
    expect(args).not.toContain('--n-cpu-moe');
  });

  it('always binds to localhost', () => {
    expect(buildArgs({ ...base, profile: validateProfile({ ollamaModel: 'x' }) })).toEqual(expect.arrayContaining(['--host', '127.0.0.1']));
  });
});

describe('turbo names', () => {
  it('recognizes the prefix', () => {
    expect(isTurboModel('turbo/moe')).toBe(true);
    expect(isTurboModel('qwen3:4b')).toBe(false);
    expect(aliasOf('turbo/moe')).toBe('moe');
  });
});
