import { describe, expect, it } from 'vitest';
import { estimateTokens, estimateTotal, nearLimit } from './context.js';

const msg = (chars: number) => ({ content: 'x'.repeat(chars) });

describe('context', () => {
  it('estimates 4 characters per token', () => {
    expect(estimateTokens('abcdefgh')).toBe(2);
    expect(estimateTotal([msg(400), msg(400)], 'x'.repeat(40))).toBe(210);
  });

  it('warns at 80% of the window', () => {
    expect(nearLimit(799, 1000)).toBe(false);
    expect(nearLimit(800, 1000)).toBe(true);
  });
});
