import { describe, expect, it } from 'vitest';
import { chooseModel, classifyByRules, modelForTier, parseTierAnswer } from './router.js';
import { DEFAULT_SETTINGS } from './settings.js';

const tiers = { fast: 'f', smart: 's', coder: 'c', vision: 'v', llmClassifier: false };
const chat = (content: string, extra: Record<string, unknown> = {}) => ({ model: 'router/auto', messages: [{ role: 'user', content }], ...extra });

describe('classifyByRules', () => {
  it('sends images to vision', () => {
    expect(classifyByRules({ messages: [{ role: 'user', content: 'hi', images: ['abc'] }] })).toBe('vision');
    expect(classifyByRules({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'x' } }] }] })).toBe('vision');
  });

  it('sends code to coder', () => {
    expect(classifyByRules(chat('fix this bug in my parser'))).toBe('coder');
    expect(classifyByRules(chat('```js\nlet a = 1\n```'))).toBe('coder');
    expect(classifyByRules({ prompt: 'write a function that adds' })).toBe('coder');
  });

  it('sends long, complex or think requests to smart', () => {
    expect(classifyByRules(chat('x'.repeat(2000)))).toBe('smart');
    expect(classifyByRules(chat('Compare two ways to cook rice'))).toBe('smart');
    expect(classifyByRules(chat('hello', { think: true }))).toBe('smart');
  });

  it('uses fast for the rest', () => {
    expect(classifyByRules(chat('What is the capital of France?'))).toBe('fast');
  });
});

describe('model tiers', () => {
  it('falls back when a tier is empty', () => {
    expect(modelForTier('coder', { ...tiers, coder: '' })).toBe('s');
    expect(modelForTier('vision', { ...tiers, vision: '', smart: '' })).toBe('f');
  });

  it('throws when no tier is set', () => {
    expect(() => modelForTier('fast', DEFAULT_SETTINGS.router)).toThrow(/fast/);
  });
});

describe('LLM classifier', () => {
  it('strips think blocks and reads one word', () => {
    expect(parseTierAnswer('<think>coder? no</think>\nSmart.')).toBe('smart');
    expect(parseTierAnswer('<think>still thinking')).toBeNull();
    expect(parseTierAnswer('banana')).toBeNull();
  });

  it('uses the answer, and the rules when the answer is unusable', async () => {
    const on = { ...tiers, llmClassifier: true };
    expect((await chooseModel(chat('hello there'), on, async () => 'coder')).model).toBe('c');
    expect((await chooseModel(chat('hello there'), on, async () => '<think>')).model).toBe('f');
    expect((await chooseModel(chat('hello there'), on, async () => { throw new Error('down'); })).model).toBe('f');
  });
});
