import { describe, expect, it } from 'vitest';
import { extractAnswer, extractCode, isCorrect, percent } from './grading.js';

describe('answers', () => {
  it('uses the last ANSWER line', () => {
    expect(extractAnswer('I will end with ANSWER: x\nthinking...\nANSWER: 391.')).toBe('391.');
    expect(extractAnswer('no marker')).toBeNull();
  });

  it('matches after normalizing', () => {
    expect(isCorrect('391.', '391')).toBe(true);
    expect(isCorrect('**Saturday**', 'saturday')).toBe(true);
    expect(isCorrect('3,500', '3500')).toBe(true);
    expect(isCorrect('150.0', '150')).toBe(true);
    expect(isCorrect('Yes!', 'yes')).toBe(true);
    expect(isCorrect('no', 'yes')).toBe(false);
    expect(isCorrect(null, 'yes')).toBe(false);
  });
});

describe('extractCode', () => {
  it('prefers the javascript block', () => {
    const reply = 'text\n```python\nx=1\n```\n```javascript\nfunction a(){}\n```';
    expect(extractCode(reply)).toBe('function a(){}');
  });

  it('falls back to the first block, then null', () => {
    expect(extractCode('```\nfunction b(){}\n```')).toBe('function b(){}');
    expect(extractCode('no code')).toBeNull();
  });
});

describe('percent', () => {
  it('rounds and handles zero', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBe(0);
  });
});
