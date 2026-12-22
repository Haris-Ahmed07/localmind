import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn.js';

export type ToastVariant = 'info' | 'success' | 'error';

export interface ToastOptions {
  title: string;
  description?: string;
  variant?: ToastVariant;
  /** Milliseconds before it closes. Default 5000. Use 0 to keep it until closed. */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

interface ToastApi {
  toast: (options: ToastOptions) => void;
}

const DEFAULT_DURATION_MS = 5000;
const MAX_TOASTS = 4;
const ToastContext = createContext<ToastApi | null>(null);

const ICON = { info: Info, success: CircleCheck, error: CircleAlert } as const;
const ICON_TONE = { info: 'text-accent', success: 'text-ok', error: 'text-danger' } as const;

/** Put it once near the root. Then call `useToast()` anywhere below. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number): void => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setItems((old) => old.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (options: ToastOptions): void => {
      const id = nextId.current++;
      setItems((old) => [...old.slice(-(MAX_TOASTS - 1)), { ...options, id }]);
      const duration = options.duration ?? DEFAULT_DURATION_MS;
      if (duration > 0) timers.current.set(id, window.setTimeout(() => dismiss(id), duration));
    },
    [dismiss],
  );

  useEffect(() => {
    const active = timers.current;
    return () => active.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const api = useMemo<ToastApi>(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="ux pointer-events-none fixed inset-x-3 bottom-3 z-[80] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-5 sm:right-5 sm:items-end">
        {items.map((item) => {
          const variant = item.variant ?? 'info';
          const Icon = ICON[variant];
          return (
            <div
              key={item.id}
              role={variant === 'error' ? 'alert' : 'status'}
              className="anim-rise pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border border-line-strong bg-surface-2 p-3 pl-3.5 text-sm text-fg shadow-lg"
            >
              <Icon size={18} aria-hidden="true" className={cn('mt-0.5', ICON_TONE[variant])} />
              <div className="min-w-0 flex-1">
                <p className="font-medium leading-5">{item.title}</p>
                {item.description && <p className="mt-0.5 break-words text-[13px] leading-5 text-muted">{item.description}</p>}
              </div>
              <button type="button" onClick={() => dismiss(item.id)} aria-label="Dismiss" className="ctl -m-1.5 grid size-9 shrink-0 place-items-center rounded-md text-subtle transition-colors hover:bg-surface-3 hover:text-fg pointer-coarse:size-11">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast needs a ToastProvider above it.');
  return api;
}
