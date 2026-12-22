import { describe, expect, it } from 'vitest';
import { initStream, liveTokensPerSecond, parseChunk, reduceStream, thinkingSeconds } from './streamState.js';

const chunk = (message: Record<string, string>, extra: Record<string, unknown> = {}) => parseChunk({ message, done: false, ...extra });

describe('stream reducer', () => {
  it('collects content tokens and the first token time', () => {
    let state = initStream(0);
    state = reduceStream(state, chunk({ content: 'Hel' }), 100);
    state = reduceStream(state, chunk({ content: 'lo' }), 200);
    expect(state).toMatchObject({ content: 'Hello', tokens: 2, firstTokenAt: 100, thinkingEndedAt: null });
    expect(liveTokensPerSecond(state, 1100)).toBeCloseTo(2);
  });

  it('keeps thinking apart and marks when it ended', () => {
    let state = initStream(0);
    state = reduceStream(state, chunk({ thinking: 'hmm' }), 1000);
    state = reduceStream(state, chunk({ thinking: ' ok' }), 2000);
    state = reduceStream(state, chunk({ content: 'Answer' }), 3000);
    expect(state.thinking).toBe('hmm ok');
    expect(state.content).toBe('Answer');
    expect(state.thinkingEndedAt).toBe(3000);
    expect(thinkingSeconds(state, 9000)).toBe(3);
  });

  it('reads the final stats and ignores empty chunks for the token count', () => {
    let state = initStream(0);
    state = reduceStream(state, chunk({ content: 'a' }), 10);
    state = reduceStream(
      state,
      chunk({ content: '' }, { done: true, eval_count: 5, eval_duration: 1e9, prompt_eval_count: 3, total_duration: 2e9 }),
      20,
    );
    expect(state.done).toBe(true);
    expect(state.tokens).toBe(1);
    expect(state.stats).toMatchObject({ evalCount: 5, evalDuration: 1e9, promptEvalCount: 3, totalDuration: 2e9 });
  });

  it('moves <think> tags in content to thinking, also when split across chunks', () => {
    let state = initStream(0);
    for (const [index, piece] of ['<thi', 'nk>plan', ' it</th', 'ink>Ans', 'wer'].entries()) state = reduceStream(state, chunk({ content: piece }), 100 * (index + 1));
    expect(state.thinking).toBe('plan it');
    expect(state.content).toBe('Answer');
    expect(state.thinkingEndedAt).toBe(400);
  });

  it('keeps an unclosed <think> at the start as thinking and releases held text at the end', () => {
    let state = initStream(0);
    state = reduceStream(state, chunk({ content: '<think>still going <' }), 10);
    expect(state.thinking).toBe('still going ');
    state = reduceStream(state, chunk({ content: '' }, { done: true }), 20);
    expect(state.thinking).toBe('still going <');
    expect(state.content).toBe('');
  });

  it('does not eat a lone "<" in the answer', () => {
    let state = initStream(0);
    state = reduceStream(state, chunk({ content: 'a <' }), 1);
    state = reduceStream(state, chunk({ content: ' b' }), 2);
    expect(state.content).toBe('a < b');
  });

  it('survives bad input', () => {
    expect(parseChunk(null)).toEqual({ content: '', thinking: '', done: false, stats: null });
    expect(parseChunk({ message: { content: 5 } }).content).toBe('');
  });
});
