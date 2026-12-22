import { describe, expect, it } from 'vitest';
import { summarizerHint } from './summarizerHint.js';

const GB = 1024 ** 3;
const model = (name: string, gb: number) => ({ name, size: gb * GB, modified_at: '' });

describe('summarizerHint', () => {
  it('suggests a bigger installed model when the current one is small', () => {
    const hint = summarizerHint([model('qwen3:4b', 2.5), model('qwen3:8b', 5), model('nomic-embed-text', 9)], 'qwen3:4b', 'qwen3:4b');
    expect(hint).toContain('qwen3:8b');
    expect(hint).not.toContain('nomic');
  });

  it('says to pull a bigger model when only small ones exist', () => {
    expect(summarizerHint([model('qwen3:4b', 2.5)], '', 'qwen3:4b')).toContain('Pull a 7B');
  });

  it('gives a plain tip when the model is already big', () => {
    expect(summarizerHint([model('big:14b', 9)], 'big:14b', '')).toContain('7B or bigger');
  });
});
