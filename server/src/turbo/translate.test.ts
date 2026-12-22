import { describe, expect, it } from 'vitest';
import { decideRoute } from './route.js';
import { nativeToOpenAi, openAiToNative, SseToNdjson } from './translate.js';

const now = () => new Date('2026-01-01T00:00:00Z');

describe('nativeToOpenAi', () => {
  it('maps options, format and think', () => {
    const body = nativeToOpenAi(
      'chat',
      {
        messages: [{ role: 'user', content: 'hi', images: ['AAAA'] }],
        options: { num_predict: 50, temperature: 0.2, top_p: 0.9, top_k: 40, min_p: 0.05, repeat_penalty: 1.1, seed: 7, stop: ['x'], num_ctx: 99 },
        format: 'json',
        think: false,
      },
      'turbo/a',
    );
    expect(body).toMatchObject({
      model: 'turbo/a', stream: true, max_tokens: 50, temperature: 0.2, top_p: 0.9, top_k: 40, min_p: 0.05, repeat_penalty: 1.1, seed: 7, stop: ['x'],
      response_format: { type: 'json_object' }, chat_template_kwargs: { enable_thinking: false },
    });
    expect(body).not.toHaveProperty('num_ctx');
    expect((body.messages as Array<{ content: unknown }>)[0]?.content).toEqual([
      { type: 'text', text: 'hi' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  it('respects stream:false and omits max_tokens for -1', () => {
    const body = nativeToOpenAi('chat', { messages: [], stream: false, options: { num_predict: -1 } }, 'turbo/a');
    expect(body.stream).toBe(false);
    expect(body).not.toHaveProperty('max_tokens');
  });

  it('turns a generate prompt into messages', () => {
    const body = nativeToOpenAi('generate', { prompt: 'Why?', system: 'Be brief' }, 'turbo/a');
    expect(body.messages).toEqual([{ role: 'system', content: 'Be brief' }, { role: 'user', content: 'Why?' }]);
  });
});

const timings = { predicted_n: 20, predicted_ms: 2000, prompt_n: 10, prompt_ms: 500 };

describe('openAiToNative (no stream)', () => {
  it('fills the Ollama fields from timings', () => {
    const native = openAiToNative(
      'chat',
      { choices: [{ message: { content: 'Hello', reasoning_content: 'hmm' }, finish_reason: 'stop' }], timings },
      'turbo/a',
      now(),
    );
    expect(native).toMatchObject({
      model: 'turbo/a', done: true, done_reason: 'stop', message: { role: 'assistant', content: 'Hello', thinking: 'hmm' },
      eval_count: 20, eval_duration: 2_000_000_000, prompt_eval_count: 10, prompt_eval_duration: 500_000_000, total_duration: 2_500_000_000,
    });
  });

  it('falls back to usage and supports generate', () => {
    const native = openAiToNative('generate', { choices: [{ message: { content: 'ok' } }], usage: { completion_tokens: 3, prompt_tokens: 4 } }, 'turbo/a', now());
    expect(native).toMatchObject({ response: 'ok', eval_count: 3, prompt_eval_count: 4 });
  });
});

describe('SseToNdjson', () => {
  const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

  it('translates SSE chunks to NDJSON and ends with the timings', () => {
    const translator = new SseToNdjson('chat', 'turbo/a', now);
    const out: string[] = [];
    out.push(...translator.push(sse({ choices: [{ delta: { reasoning_content: 'think' } }] })));
    // The second event is split across two network chunks.
    const second = sse({ choices: [{ delta: { content: 'Hel' } }] });
    out.push(...translator.push(second.slice(0, 15)), ...translator.push(second.slice(15)));
    out.push(...translator.push(sse({ choices: [{ delta: {}, finish_reason: 'length' }], timings })));
    out.push(...translator.push('data: [DONE]\n\n'));
    out.push(...translator.end());
    const lines = out.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ message: { thinking: 'think', content: '' }, done: false });
    expect(lines[1]).toMatchObject({ message: { content: 'Hel' }, done: false });
    expect(lines[2]).toMatchObject({ done: true, done_reason: 'length', eval_count: 20, eval_duration: 2_000_000_000, prompt_eval_count: 10 });
  });

  it('still writes a final line when [DONE] never comes', () => {
    const translator = new SseToNdjson('generate', 'turbo/a', now);
    translator.push(sse({ choices: [{ delta: { content: 'x' } }] }));
    const last = JSON.parse(translator.end().at(-1) ?? '{}') as Record<string, unknown>;
    expect(last).toMatchObject({ done: true, response: '' });
  });
});

describe('decideRoute', () => {
  it('always merges the listings (they hold router/auto)', () => {
    expect(decideRoute('GET', '/api/tags', undefined)).toEqual({ kind: 'listing' });
    expect(decideRoute('GET', '/v1/models', undefined)).toEqual({ kind: 'listing' });
    expect(decideRoute('GET', '/api/show', undefined)).toEqual({ kind: 'ollama', stopTurbo: false });
  });

  it('stops turbo before Ollama inference', () => {
    expect(decideRoute('POST', '/api/chat', 'qwen3:4b')).toEqual({ kind: 'ollama', stopTurbo: true });
    expect(decideRoute('POST', '/v1/embeddings', 'qwen3:4b')).toEqual({ kind: 'ollama', stopTurbo: true });
    expect(decideRoute('POST', '/api/pull', 'qwen3:4b')).toEqual({ kind: 'ollama', stopTurbo: false });
  });

  it('routes turbo models', () => {
    expect(decideRoute('POST', '/api/chat', 'turbo/a')).toEqual({ kind: 'native', native: 'chat' });
    expect(decideRoute('POST', '/api/generate', 'turbo/a')).toEqual({ kind: 'native', native: 'generate' });
    expect(decideRoute('POST', '/v1/chat/completions', 'turbo/a')).toEqual({ kind: 'forward' });
    expect(decideRoute('POST', '/api/show', 'turbo/a')).toEqual({ kind: 'show' });
    expect(decideRoute('POST', '/api/pull', 'turbo/a')).toEqual({ kind: 'unsupported' });
    expect(decideRoute('DELETE', '/api/delete', 'turbo/a')).toEqual({ kind: 'unsupported' });
  });
});
