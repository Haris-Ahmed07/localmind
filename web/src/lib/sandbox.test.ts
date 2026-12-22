import { describe, expect, it } from 'vitest';
import { FRAME_SOURCE, parseFrameMessage } from './sandbox.js';
import type { CodingTask } from './testData.js';

const task = { name: 't', functionName: 'f', tests: [{ args: [1], expected: 2 }, { args: [2], expected: 3 }] } as unknown as CodingTask;
const good = [{ passed: true, detail: 'ok' }, { passed: false, detail: 'Expected 3, got 4' }];

describe('parseFrameMessage', () => {
  it('returns the outcomes for the right nonce', () => {
    expect(parseFrameMessage({ nonce: 'n1', outcomes: good }, 'n1', task)).toEqual(good);
  });

  it('ignores messages with another nonce or a wrong shape', () => {
    expect(parseFrameMessage({ nonce: 'x', outcomes: good }, 'n1', task)).toBeNull();
    expect(parseFrameMessage(null, 'n1', task)).toBeNull();
    expect(parseFrameMessage('text', 'n1', task)).toBeNull();
  });

  it('fails every test for a frame error', () => {
    const result = parseFrameMessage({ nonce: 'n1', error: 'boom' }, 'n1', task);
    expect(result).toEqual([{ passed: false, detail: 'Worker error: boom' }, { passed: false, detail: 'Worker error: boom' }]);
  });

  it('fails every test when the outcomes are invalid', () => {
    for (const outcomes of [good.slice(0, 1), [{ passed: 'yes', detail: 'x' }, good[1]], 'nope', undefined]) {
      const result = parseFrameMessage({ nonce: 'n1', outcomes }, 'n1', task);
      expect(result).toHaveLength(2);
      expect(result?.every((o) => !o.passed)).toBe(true);
    }
  });
});

describe('FRAME_SOURCE', () => {
  it('blocks the network with a content security policy', () => {
    expect(FRAME_SOURCE).toContain("connect-src 'none'");
    expect(FRAME_SOURCE).toContain("default-src 'none'");
  });
});
