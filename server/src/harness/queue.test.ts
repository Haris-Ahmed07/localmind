import { describe, expect, it } from 'vitest';
import { RequestQueue, parsePriority, QueueFullError, type Priority } from './queue.js';

const limits = { maxConcurrent: 1, maxQueue: 3, timeoutS: 300, maxSwapDelayS: 20 };

function setup(overrides: Partial<typeof limits> = {}) {
  let time = 0;
  const queue = new RequestQueue(() => ({ ...limits, ...overrides }), () => time);
  const order: string[] = [];
  const submit = (label: string, priority: Priority, model: string | null) =>
    queue.acquire({ priority, model, path: '/api/chat' }).then((slot) => {
      order.push(label);
      return slot;
    });
  return { queue, order, submit, advance: (ms: number) => { time += ms; } };
}

describe('RequestQueue', () => {
  it('runs waiting requests by priority, then arrival', async () => {
    const { submit, order } = setup({ maxQueue: 10 });
    const first = await submit('first', 'normal', 'a');
    void submit('bg', 'background', 'a');
    void submit('normal', 'normal', 'a');
    void submit('interactive', 'interactive', 'a');
    first.release();
    await Promise.resolve();
    expect(order).toEqual(['first', 'interactive']);
  });

  it('prefers the loaded model inside one priority class', async () => {
    const { submit, order } = setup({ maxQueue: 10 });
    const first = await submit('first', 'normal', 'a');
    void submit('other', 'normal', 'b');
    void submit('same', 'normal', 'a');
    first.release();
    await Promise.resolve();
    expect(order).toEqual(['first', 'same']);
  });

  it('never delays a request more than maxSwapDelayS for the loaded model rule', async () => {
    const { submit, order, advance } = setup({ maxQueue: 10, maxSwapDelayS: 20 });
    const first = await submit('first', 'normal', 'a');
    void submit('other', 'normal', 'b');
    const a2 = submit('a2', 'normal', 'a');
    void submit('a3', 'normal', 'a');
    first.release();
    const a2Slot = await a2;
    expect(order).toEqual(['first', 'a2']);
    advance(21_000);
    a2Slot.release();
    await Promise.resolve();
    expect(order).toEqual(['first', 'a2', 'other']);
  });

  it('returns the head at once when maxSwapDelayS is 0', async () => {
    const { submit, order } = setup({ maxQueue: 10, maxSwapDelayS: 0 });
    const first = await submit('first', 'normal', 'a');
    void submit('other', 'normal', 'b');
    void submit('same', 'normal', 'a');
    first.release();
    await Promise.resolve();
    expect(order).toEqual(['first', 'other']);
  });

  it('runs mixed models side by side when maxConcurrent is above 1', async () => {
    const { queue, submit, order } = setup({ maxQueue: 10, maxConcurrent: 2 });
    const a = await submit('a1', 'normal', 'a');
    await submit('b1', 'normal', 'b');
    void submit('a2', 'normal', 'a');
    void submit('b2', 'normal', 'b');
    expect(queue.snapshot().running).toHaveLength(2);
    expect(queue.snapshot().waiting).toHaveLength(2);
    a.release();
    await Promise.resolve();
    expect(order).toEqual(['a1', 'b1', 'b2']);
    expect(queue.snapshot().running).toHaveLength(2);
  });

  it('returns 503 when the queue is full', async () => {
    const { queue, submit } = setup({ maxQueue: 1 });
    await submit('run', 'normal', 'a');
    void submit('wait', 'normal', 'a');
    await expect(queue.acquire({ priority: 'normal', model: 'a', path: '/x' })).rejects.toBeInstanceOf(QueueFullError);
  });

  it('removes a waiting request when its client disconnects', async () => {
    const { queue, submit } = setup({ maxQueue: 5 });
    await submit('run', 'normal', 'a');
    const controller = new AbortController();
    const waiting = queue.acquire({ priority: 'normal', model: 'a', path: '/x', signal: controller.signal });
    expect(queue.snapshot().waiting).toHaveLength(1);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(queue.snapshot().waiting).toHaveLength(0);
  });

  it('reports wait time and lists no prompt content', async () => {
    const { queue, submit, advance } = setup({ maxQueue: 5 });
    const first = await submit('run', 'normal', 'a');
    const waiting = queue.acquire({ priority: 'normal', model: 'a', path: '/x' });
    advance(1500);
    first.release();
    expect((await waiting).waitMs).toBe(1500);
    expect(Object.keys(queue.snapshot().running[0] ?? {}).sort()).toEqual(['ageMs', 'id', 'model', 'path', 'priority']);
  });

  it('parses the priority header', () => {
    expect(parsePriority('Interactive')).toBe('interactive');
    expect(parsePriority('nonsense')).toBe('normal');
    expect(parsePriority(undefined)).toBe('normal');
  });
});
