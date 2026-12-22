import { useEffect, useMemo, useRef, useState } from 'react';
import { advance, BASE_RATE, shownLength } from '../lib/smoothStream.js';

/** `off` shows the text as it is. `live` paces the reveal. `ended` flushes the rest quickly. */
export type PaceMode = 'off' | 'live' | 'ended';

/** A long text is parsed as markdown at most this often. */
const LONG_TEXT_CHARS = 2000;
const LONG_TEXT_INTERVAL_MS = 50;

export const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Pace {
  target: string;
  ended: boolean;
  baseRate: number;
  position: number;
  count: number;
  last: number;
  shownAt: number;
  frame: number;
}

/**
 * Shows `target` a few characters at a time, so bursts of tokens look smooth.
 * One animation-frame loop moves a reveal cursor. React renders only when the visible length changes.
 * With reduced motion, or in a hidden tab, the text shows at once.
 */
export function useSmoothText(target: string, mode: PaceMode, baseRate = BASE_RATE): string {
  const [count, setCount] = useState(mode === 'off' ? target.length : 0);
  const pace = useRef<Pace>({ target, ended: false, baseRate, position: 0, count: 0, last: 0, shownAt: 0, frame: 0 });

  useEffect(() => {
    if (mode === 'off') return;
    const state = pace.current;
    state.target = target;
    state.ended = mode === 'ended';
    state.baseRate = baseRate;
    state.position = Math.min(state.position, target.length);
    if (state.frame !== 0) return;
    const step = (now: number): void => {
      const dt = now - state.last;
      state.last = now;
      const received = state.target.length;
      state.position = prefersReducedMotion() || document.hidden
        ? received
        : advance({ position: state.position, received, dtMs: dt, ended: state.ended, baseRate: state.baseRate });
      const length = shownLength(state.target, state.position);
      const slow = received > LONG_TEXT_CHARS && now - state.shownAt < LONG_TEXT_INTERVAL_MS && length < received;
      if (length !== state.count && !slow) {
        state.count = length;
        state.shownAt = now;
        setCount(length);
      }
      state.frame = state.position < received || state.count < received ? requestAnimationFrame(step) : 0;
    };
    state.last = performance.now();
    state.frame = requestAnimationFrame(step);
  }, [target, mode, baseRate]);

  useEffect(() => () => {
    cancelAnimationFrame(pace.current.frame);
    pace.current.frame = 0;
  }, []);

  return useMemo(() => (mode === 'off' ? target : target.slice(0, Math.min(count, target.length))), [mode, target, count]);
}
