import { describe, expect, it } from 'vitest';
import { initWork, LOADING_AFTER_MS, reduceWork, SEARCH_MAX_MS, toolLabel, workLabel } from './workingPhase.js';

describe('reduceWork', () => {
  it('starts with reading, or searching when knowledge is on', () => {
    expect(initWork('m', false, false).phase).toBe('reading');
    expect(initWork('m', true, false).phase).toBe('searching');
  });

  it('moves a cold model to loading after the delay', () => {
    const state = initWork('qwen3', false, true);
    expect(reduceWork(state, { type: 'tick', elapsedMs: LOADING_AFTER_MS - 1 }).phase).toBe('reading');
    const loading = reduceWork(state, { type: 'tick', elapsedMs: LOADING_AFTER_MS });
    expect(workLabel(loading)).toBe('Loading qwen3…');
  });

  it('learns later that the model was not loaded', () => {
    const state = reduceWork(initWork('m', false, false), { type: 'cold' });
    expect(reduceWork(state, { type: 'tick', elapsedMs: LOADING_AFTER_MS }).phase).toBe('loading');
  });

  it('keeps reading for a warm model', () => {
    expect(reduceWork(initWork('m', false, false), { type: 'tick', elapsedMs: 9000 }).phase).toBe('reading');
  });

  it('leaves searching when the sources arrive or the search takes too long', () => {
    const state = initWork('m', true, false);
    expect(reduceWork(state, { type: 'sources' }).phase).toBe('reading');
    expect(reduceWork(state, { type: 'tick', elapsedMs: SEARCH_MAX_MS }).phase).toBe('reading');
  });

  it('shows a tool call and goes back after the result', () => {
    const called = reduceWork(initWork('m', false, false), { type: 'tool_call', name: 'calculator', args: {} });
    expect(workLabel(called)).toBe('Using calculator…');
    expect(reduceWork(called, { type: 'tool_result' }).phase).toBe('reading');
  });
});

describe('toolLabel', () => {
  it('names the host for a URL', () => {
    expect(toolLabel('fetch_url', { url: 'https://example.com/a' })).toBe('Reading example.com…');
  });

  it('turns an underscore name into words', () => {
    expect(toolLabel('web_search', { query: 'x' })).toBe('Using web search…');
  });
});

describe('deep_research progress', () => {
  it('shows the status text of the tool', () => {
    let state = initWork('m', false, false);
    state = reduceWork(state, { type: 'tool_call', name: 'deep_research', args: { question: 'q' } });
    expect(workLabel(state)).toBe('Researching…');
    state = reduceWork(state, { type: 'tool_progress', text: 'Reading 4 pages…' });
    expect(workLabel(state)).toBe('Reading 4 pages…');
    expect(workLabel(reduceWork(state, { type: 'tool_result' }))).toBe('Reading your message…');
  });
});
