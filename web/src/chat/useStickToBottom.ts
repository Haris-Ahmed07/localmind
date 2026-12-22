import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const STUCK_DISTANCE_PX = 56;

interface StickToBottom {
  scroller: RefObject<HTMLDivElement | null>;
  content: RefObject<HTMLDivElement | null>;
  /** False when the user has scrolled up. The jump button shows then. */
  atBottom: boolean;
  /** Scrolls down and follows the stream again. */
  jump: (smooth?: boolean) => void;
}

/**
 * Follows new content while the user stays at the bottom. Scrolling up stops it.
 * `active` is false while the thread is not on screen. A ResizeObserver on the content catches growth that has no scroll event (streaming, images, code).
 */
export function useStickToBottom(active: boolean): StickToBottom {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  const toBottom = useCallback((smooth: boolean): void => {
    const element = scroller.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  }, []);

  useEffect(() => {
    const element = scroller.current;
    const inner = content.current;
    if (!active || !element || !inner) return;
    let lastTop = element.scrollTop;
    // Content can grow between our own scroll and its scroll event, so only a move up counts as "the user left".
    const onScroll = (): void => {
      const movedUp = element.scrollTop < lastTop - 2;
      lastTop = element.scrollTop;
      const near = element.scrollHeight - element.scrollTop - element.clientHeight < STUCK_DISTANCE_PX;
      if (near) stuck.current = true;
      else if (movedUp) stuck.current = false;
      setAtBottom(stuck.current);
    };
    const observer = new ResizeObserver(() => {
      if (stuck.current) toBottom(false);
    });
    observer.observe(inner);
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', onScroll);
    };
  }, [toBottom, active]);

  const jump = useCallback((smooth = true): void => {
    stuck.current = true;
    setAtBottom(true);
    toBottom(smooth);
  }, [toBottom]);

  return { scroller, content, atBottom, jump };
}
