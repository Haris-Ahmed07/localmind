import { describe, expect, it } from 'vitest';
import type { StoredMessage } from '../lib/chatApi.js';
import { reduceStream } from '../lib/streamState.js';
import {
  canChoose, canCompare, isBusy, keepInstalled, nextWaiting, panelAtScroll, pickAnswer, startCompare, stopAll, thinkFor, toggleCompareModel, updateRun,
  type CompareRun, type CompareState,
} from './compareState.js';

const question: StoredMessage = { role: 'user', content: 'Why is the sky blue?', createdAt: 't' };
const withText = (state: CompareState, index: number, content: string, thinking = ''): CompareState => {
  const run = state.runs[index];
  if (!run) throw new Error('no run');
  return updateRun(state, index, { stream: reduceStream(run.stream, { content, thinking, done: false, stats: null }, 1) });
};
const toMessage = (run: CompareRun): StoredMessage => ({ role: 'assistant', content: run.stream.content, ...(run.stream.thinking && { thinking: run.stream.thinking }), stats: { model: run.model, evalCount: 3, tokensPerSecond: 9, totalMs: 100 }, createdAt: 't' });

describe('model choice', () => {
  it('adds and removes models and stops at three', () => {
    let selected: string[] = [];
    for (const name of ['a', 'b', 'c', 'd']) selected = toggleCompareModel(selected, name);
    expect(selected).toEqual(['a', 'b', 'c']);
    expect(toggleCompareModel(selected, 'b')).toEqual(['a', 'c']);
  });

  it('needs two or three models', () => {
    expect(canCompare(['a'])).toBe(false);
    expect(canCompare(['a', 'b'])).toBe(true);
    expect(canCompare(['a', 'b', 'c'])).toBe(true);
    expect(canCompare(['a', 'b', 'c', 'd'])).toBe(false);
  });

  it('drops models that are no longer installed', () => {
    expect(keepInstalled(['a', 'b', 'c'], ['a', 'c'])).toEqual(['a', 'c']);
  });

  it('sets the think flag by the thinking mode of the model', () => {
    expect(thinkFor('always', false)).toBe(true);
    expect(thinkFor('optional', false)).toBe(false);
    expect(thinkFor('optional', true)).toBe(true);
    expect(thinkFor('none', true)).toBeUndefined();
  });
});

describe('compare flow', () => {
  it('runs the models one after another', () => {
    let state = startCompare(['a', 'b', 'c'], question, 0);
    expect(state.runs.map((run) => run.status)).toEqual(['waiting', 'waiting', 'waiting']);
    expect(nextWaiting(state)).toBe(0);
    state = updateRun(state, 0, { status: 'running' });
    expect(nextWaiting(state)).toBe(1);
    expect(isBusy(state)).toBe(true);
    state = updateRun(updateRun(updateRun(state, 0, { status: 'done' }), 1, { status: 'done' }), 2, { status: 'done' });
    expect(nextWaiting(state)).toBe(-1);
    expect(isBusy(state)).toBe(false);
  });

  it('keeps the text of a stopped model and marks the models that never started', () => {
    let state = startCompare(['a', 'b', 'c'], question, 0);
    state = withText(updateRun(state, 0, { status: 'done' }), 0, 'first');
    state = withText(updateRun(state, 1, { status: 'running' }), 1, 'partial');
    state = stopAll(state);
    expect(state.runs.map((run) => run.status)).toEqual(['done', 'stopped', 'stopped']);
    expect(state.runs[1]?.stream.content).toBe('partial');
    expect(isBusy(state)).toBe(false);
  });

  it('lets a failed model fail alone', () => {
    let state = startCompare(['a', 'b'], question, 0);
    state = updateRun(state, 0, { status: 'error', error: 'model not found' });
    state = withText(updateRun(state, 1, { status: 'done' }), 1, 'ok');
    expect(canChoose(state, 0)).toBe(false);
    expect(canChoose(state, 1)).toBe(true);
  });
});

describe('pickAnswer', () => {
  const finished = (): CompareState => {
    let state = startCompare(['a', 'b', 'c'], question, 0);
    state = withText(updateRun(state, 0, { status: 'done' }), 0, 'answer a', 'thought a');
    state = withText(updateRun(state, 1, { status: 'done' }), 1, 'answer b');
    return withText(updateRun(state, 2, { status: 'done' }), 2, 'answer c');
  };

  it('keeps the chosen answer and stores the others as alternatives', () => {
    const message = pickAnswer(finished(), 1, toMessage);
    expect(message?.content).toBe('answer b');
    expect(message?.stats?.model).toBe('b');
    expect(message?.alternatives?.map((alternative) => alternative.model)).toEqual(['a', 'c']);
    expect(message?.alternatives?.[0]).toMatchObject({ content: 'answer a', thinking: 'thought a', stats: { model: 'a' } });
    expect(message?.alternatives?.[0]).not.toHaveProperty('role');
  });

  it('leaves out an answer that is empty and a model that failed', () => {
    let state = startCompare(['a', 'b', 'c'], question, 0);
    state = withText(updateRun(state, 0, { status: 'done' }), 0, 'answer a');
    state = updateRun(state, 1, { status: 'error', error: 'x' });
    state = updateRun(state, 2, { status: 'stopped' });
    const message = pickAnswer(state, 0, toMessage);
    expect(message?.alternatives).toBeUndefined();
  });

  it('refuses while a model still runs, and for an empty or failed answer', () => {
    let state = finished();
    state = updateRun(state, 2, { status: 'running' });
    expect(pickAnswer(state, 0, toMessage)).toBeNull();
    expect(pickAnswer(finished(), 5, toMessage)).toBeNull();
    expect(pickAnswer(updateRun(finished(), 0, { status: 'error' }), 0, toMessage)).toBeNull();
  });
});

describe('panelAtScroll', () => {
  it('maps the scroll position to a tab', () => {
    expect(panelAtScroll(0, 300, 3)).toBe(0);
    expect(panelAtScroll(310, 300, 3)).toBe(1);
    expect(panelAtScroll(900, 300, 3)).toBe(2);
    expect(panelAtScroll(5000, 300, 3)).toBe(2);
    expect(panelAtScroll(100, 0, 3)).toBe(0);
  });
});
