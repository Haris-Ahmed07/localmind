import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { classifyThinking } from './thinkingMode.js';

const QWEN3_4B = readFileSync(new URL('../../../server/src/harness/fixtures/qwen3-4b.template.txt', import.meta.url), 'utf8');
const THINKING = ['completion', 'tools', 'thinking'];

describe('classifyThinking', () => {
  it('is none without the capability', () => expect(classifyThinking(['completion'], QWEN3_4B)).toBe('none'));
  it('is always for the real qwen3:4b template', () => expect(classifyThinking(THINKING, QWEN3_4B)).toBe('always'));
  it('is optional with an empty think prefill or enable_thinking', () => {
    expect(classifyThinking(THINKING, '{{ if not .Think }}<think>\n\n</think>{{ end }}')).toBe('optional');
    expect(classifyThinking(THINKING, '{% if enable_thinking %}')).toBe('optional');
  });
  it('is optional when the template is unknown', () => expect(classifyThinking(THINKING, '')).toBe('optional'));
});
