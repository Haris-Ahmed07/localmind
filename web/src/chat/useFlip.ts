import { useLayoutEffect, useRef, type RefObject } from 'react';

const DURATION_MS = 320;

/**
 * When `key` changes, the element has jumped to a new place. This plays it from the old place to the new one
 * (FLIP), so the composer glides to the bottom after the first message. It does nothing under reduced motion.
 */
export function useFlip(element: RefObject<HTMLElement | null>, key: unknown): void {
  const previous = useRef<{ top: number; key: unknown } | null>(null);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node) return;
    const top = node.getBoundingClientRect().top;
    const last = previous.current;
    previous.current = { top, key };
    if (!last || last.key === key || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const delta = last.top - top;
    if (Math.abs(delta) < 2) return;
    node.animate([{ transform: `translateY(${delta}px)` }, { transform: 'translateY(0)' }], { duration: DURATION_MS, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' });
  });
}
