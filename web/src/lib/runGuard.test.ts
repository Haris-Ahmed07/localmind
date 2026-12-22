import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abortableDelay, isRunCurrent } from './runGuard.js';

describe('isRunCurrent', () => {
  it('accepts the latest run in its own chat', () => {
    expect(isRunCurrent({ token: 2, chatId: 'a' }, 2, 'a')).toBe(true);
    expect(isRunCurrent({ token: 1, chatId: null }, 1, null)).toBe(true);
  });

  it('rejects an older run', () => {
    expect(isRunCurrent({ token: 1, chatId: 'a' }, 2, 'a')).toBe(false);
  });

  it('rejects a run when another chat is open', () => {
    expect(isRunCurrent({ token: 1, chatId: 'a' }, 1, 'b')).toBe(false);
    expect(isRunCurrent({ token: 1, chatId: 'a' }, 1, null)).toBe(false);
  });
});

describe('abortableDelay', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('resolves after the delay', async () => {
    let done = false;
    void abortableDelay(100, new AbortController().signal).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(99);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  it('resolves at once when the signal aborts', async () => {
    const controller = new AbortController();
    let done = false;
    void abortableDelay(10_000, controller.signal).then(() => { done = true; });
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
  });

  it('resolves at once for a signal that is already aborted', async () => {
    await expect(abortableDelay(10_000, AbortSignal.abort())).resolves.toBeUndefined();
  });
});
