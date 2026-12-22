import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CapabilityCache, classifyThinking } from './capabilities.js';
import { forceThink, stripThinkFields, thinkIsOn } from './thinkGate.js';
import { applyNativePreset } from '../presets.js';

describe('stripThinkFields', () => {
  it('removes think from a native request and reports it', () => {
    const result = stripThinkFields('/api/chat', { model: 'm', think: true, messages: [] });
    expect(result.body).toEqual({ model: 'm', messages: [] });
    expect(result.ignored).toBe(true);
  });

  it('removes think:false silently', () => {
    const result = stripThinkFields('/api/generate', { model: 'm', think: false });
    expect(result.body).toEqual({ model: 'm' });
    expect(result.ignored).toBe(false);
  });

  it('handles think and reasoning_effort on /v1', () => {
    const result = stripThinkFields('/v1/chat/completions', { model: 'm', reasoning_effort: 'high', messages: [] });
    expect(result.body).toEqual({ model: 'm', messages: [] });
    expect(result.ignored).toBe(true);
  });

  it('leaves other paths and requests without think alone', () => {
    const body = { model: 'm', think: true };
    expect(stripThinkFields('/api/embed', body).body).toBe(body);
    expect(stripThinkFields('/api/chat', { model: 'm' }).ignored).toBe(false);
  });
});

describe('CapabilityCache', () => {
  it('caches for 10 minutes and invalidates one model', async () => {
    let calls = 0;
    let time = 0;
    const cache = new CapabilityCache(async () => { calls++; return { capabilities: ['completion'], template: '' }; }, undefined, () => time);
    await cache.get('a');
    await cache.get('a');
    expect(calls).toBe(1);
    cache.invalidate('a');
    await cache.get('a');
    expect(calls).toBe(2);
    time += 11 * 60 * 1000;
    await cache.get('a');
    expect(calls).toBe(3);
  });

  it('uses the Ollama model of a turbo alias', async () => {
    const asked: string[] = [];
    const cache = new CapabilityCache(async (model) => { asked.push(model); return { capabilities: ['thinking'], template: '' }; }, (m) => (m === 'turbo/x' ? 'qwen3:4b' : m));
    expect(await cache.get('turbo/x')).toEqual(['thinking']);
    expect(asked).toEqual(['qwen3:4b']);
  });

  it('returns null and does not cache when /api/show fails (fail open)', async () => {
    let calls = 0;
    const cache = new CapabilityCache(async () => { calls++; return null; });
    expect(await cache.get('a')).toBeNull();
    expect(await cache.get('a')).toBeNull();
    expect(calls).toBe(2);
  });
});

describe('preset think exclusion', () => {
  it('does not add think from a preset when think is not allowed', () => {
    const body = { model: 'm', messages: [{ role: 'user', content: 'hi' }] };
    expect(applyNativePreset('chat', body, { think: true }, false)).not.toHaveProperty('think');
    expect(applyNativePreset('chat', body, { think: true })).toHaveProperty('think', true);
  });
});

const QWEN3_4B_TEMPLATE = readFileSync(new URL('./fixtures/qwen3-4b.template.txt', import.meta.url), 'utf8');
const THINKING = ['completion', 'tools', 'thinking'];

describe('classifyThinking', () => {
  it('is none without the thinking capability', () => {
    expect(classifyThinking(['completion'], QWEN3_4B_TEMPLATE)).toBe('none');
  });

  it('is always for the real qwen3:4b template (it prints <think> and has no off path)', () => {
    expect(classifyThinking(THINKING, QWEN3_4B_TEMPLATE)).toBe('always');
  });

  it('is optional when the template prefills an empty think block', () => {
    const template = '{{ if not .Think }}<think>\n\n</think>\n\n{{ end }}';
    expect(classifyThinking(THINKING, template)).toBe('optional');
    expect(classifyThinking(THINKING, '<|im_start|>assistant\n<think>\n\n</think>\n\n')).toBe('optional');
  });

  it('is optional when the template names enable_thinking or tests a false Think', () => {
    expect(classifyThinking(THINKING, '{%- if enable_thinking is defined %}')).toBe('optional');
    expect(classifyThinking(THINKING, '{{- if and $.IsThinkSet (not $.Think) -}}<think></think>{{ end }}')).toBe('optional');
    expect(classifyThinking(THINKING, '{{ if eq .Think false }}x{{ end }}')).toBe('optional');
  });

  it('is always when only the history prints thinking, or for a think level template', () => {
    expect(classifyThinking(THINKING, '{{ if and .IsThinkSet .Thinking }}<think>{{ .Thinking }}</think>{{ end }}')).toBe('always');
    expect(classifyThinking(THINKING, '{{ .ThinkLevel }}')).toBe('always');
  });

  it('is optional when the template is unknown (fail open)', () => {
    expect(classifyThinking(THINKING, '')).toBe('optional');
  });
});

describe('CapabilityCache thinking mode', () => {
  it('classifies from the template and caches it', async () => {
    const cache = new CapabilityCache(async () => ({ capabilities: THINKING, template: QWEN3_4B_TEMPLATE }));
    expect((await cache.getInfo('qwen3:4b'))?.thinkingMode).toBe('always');
    expect(await cache.get('qwen3:4b')).toEqual(THINKING);
  });
});

describe('forceThink', () => {
  it('turns think on for think:false and for no think on native paths', () => {
    expect(forceThink('/api/chat', { model: 'm', think: false })).toEqual({ body: { model: 'm', think: true }, forced: true });
    expect(forceThink('/agent/api/chat', { model: 'm' }).body.think).toBe(true);
  });

  it('keeps an explicit think level', () => {
    const body = { model: 'm', think: 'high' };
    expect(forceThink('/api/chat', body)).toEqual({ body, forced: false });
    expect(forceThink('/api/chat', { model: 'm', think: true }).forced).toBe(false);
  });

  it('uses reasoning_effort on /v1 and drops think', () => {
    expect(forceThink('/v1/chat/completions', { model: 'm', reasoning_effort: 'none' }).body).toEqual({ model: 'm', reasoning_effort: 'medium' });
    expect(forceThink('/v1/chat/completions', { model: 'm', think: false })).toEqual({ body: { model: 'm', reasoning_effort: 'medium' }, forced: true });
    expect(forceThink('/v1/chat/completions', { model: 'm', reasoning_effort: 'high' }).forced).toBe(false);
  });

  it('leaves other paths alone', () => {
    const body = { model: 'm' };
    expect(forceThink('/api/embed', body)).toEqual({ body, forced: false });
    expect(thinkIsOn('none')).toBe(false);
    expect(thinkIsOn(true)).toBe(true);
  });
});
