import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isAbort } from './lib/api.js';
import { errorText } from './lib/format.js';

export interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Loads data on mount and on reload(). The loader must be stable (useCallback). */
export function useLoad<T>(loader: (signal: AbortSignal) => Promise<T>): LoadState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    loader(controller.signal)
      .then((value) => {
        setData(value);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setError(errorText(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [loader, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, loading, reload };
}

/** Calls the loader every intervalMs. A slow call is never overlapped by the next one. */
export function usePolling<T>(loader: (signal: AbortSignal) => Promise<T>, intervalMs: number): { data: T | null; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const tick = async (): Promise<void> => {
      if (busy.current) return;
      busy.current = true;
      try {
        setData(await loader(controller.signal));
        setError(null);
      } catch (reason) {
        if (!isAbort(reason)) setError(errorText(reason));
      } finally {
        busy.current = false;
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), intervalMs);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [loader, intervalMs]);

  return { data, error };
}

/** True while the media query matches. It follows window resizes and rotation. */
export function useMediaQuery(query: string): boolean {
  const supported = typeof window !== 'undefined' && typeof window.matchMedia === 'function';
  return useSyncExternalStore(
    (onChange) => {
      if (!supported) return () => undefined;
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => supported && window.matchMedia(query).matches,
    () => false,
  );
}
