import { describe, expect, it } from 'vitest';
import { advance, BASE_RATE, closeOpenFence, lastBlockEnd, paceRate, shownLength } from './smoothStream.js';

describe('paceRate', () => {
  it('uses the base rate for a small backlog', () => {
    expect(paceRate(5, 100, false)).toBe(BASE_RATE);
  });

  it('speeds up as the backlog grows', () => {
    expect(paceRate(700, 700, false)).toBeCloseTo(2000);
    expect(paceRate(70, 700, true)).toBeGreaterThan(paceRate(70, 700, false));
  });
});

describe('advance', () => {
  it('moves at the base rate per frame', () => {
    const next = advance({ position: 0, received: 5, dtMs: 16, ended: false });
    expect(next).toBeCloseTo(BASE_RATE * 0.016);
  });

  it('never passes what was received', () => {
    expect(advance({ position: 9.9, received: 10, dtMs: 100, ended: false })).toBe(10);
  });

  it('keeps the lag under half a second at a steady 300 chars per second', () => {
    let position = 0;
    let received = 0;
    let worst = 0;
    for (let frame = 0; frame < 300; frame++) {
      received += 300 * 0.016;
      position = advance({ position, received, dtMs: 16, ended: false });
      if (frame > 30) worst = Math.max(worst, (received - position) / 300);
    }
    expect(worst).toBeLessThan(0.5);
  });

  it('flushes the rest quickly after the end', () => {
    let position = 0;
    let ms = 0;
    while (position < 4000) {
      position = advance({ position, received: 4000, dtMs: 16, ended: true });
      ms += 16;
    }
    expect(ms).toBeLessThanOrEqual(350);
  });

  it('does not jump after a long pause', () => {
    const next = advance({ position: 0, received: 100, dtMs: 5000, ended: false });
    expect(next).toBeLessThan(100);
  });
});

describe('shownLength', () => {
  it('rounds down', () => {
    expect(shownLength('hello', 2.9)).toBe(2);
  });

  it('does not split an emoji', () => {
    expect(shownLength('a😀b', 2)).toBe(1);
  });
});

describe('closeOpenFence', () => {
  it('closes an open fence', () => {
    expect(closeOpenFence('text\n```js\nlet a')).toBe('text\n```js\nlet a\n```');
  });

  it('leaves a closed fence alone', () => {
    const closed = '```js\nlet a\n```\n';
    expect(closeOpenFence(closed)).toBe(closed);
  });
});

describe('lastBlockEnd', () => {
  it('finds the last closing tag of any block type', () => {
    expect(lastBlockEnd('<p>a</p><h2>b</h2>')).toBe(13);
    expect(lastBlockEnd('<ul><li>a</li><li>b</li></ul>')).toBe(19);
  });

  it('returns -1 without a block end', () => {
    expect(lastBlockEnd('<p>open')).toBe(-1);
  });
});
