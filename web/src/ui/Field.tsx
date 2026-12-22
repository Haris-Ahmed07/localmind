import { createContext, useContext, useId, type ReactNode } from 'react';
import { cn } from './cn.js';

interface FieldContextValue {
  id: string;
  labelId: string;
  describedBy: string | undefined;
  invalid: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/** The id and ARIA props that a control takes from its Field. Outside a Field, only an explicit id is used. */
export function useFieldControl(explicitId?: string) {
  const field = useContext(FieldContext);
  return {
    id: explicitId ?? field?.id,
    labelId: field?.labelId,
    'aria-describedby': field?.describedBy,
    'aria-invalid': field?.invalid ? (true as const) : undefined,
  };
}

/** Shared look of text-like controls. 16 px on phones stops the iOS zoom; 44 px targets on touch screens. */
export const controlClass =
  'ctl w-full rounded-sm bg-surface px-3 text-base text-fg placeholder:text-subtle shadow-[inset_0_0_0_1px_var(--border-strong)] transition-[box-shadow,background-color] duration-150 hover:shadow-[inset_0_0_0_1px_var(--fg-subtle)] focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--accent),0_0_0_3px_var(--accent-soft)] disabled:opacity-50 aria-[invalid=true]:shadow-[inset_0_0_0_1px_var(--danger)] aria-[invalid=true]:focus-visible:shadow-[inset_0_0_0_1px_var(--danger),0_0_0_3px_var(--danger-soft)] md:text-sm';
export const controlSize = 'h-10 max-sm:h-11 pointer-coarse:h-11';

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Shows "Optional" next to the label. */
  optional?: boolean;
  children: ReactNode;
  className?: string;
}

/** Label, control, hint and error. The control gets its id and ARIA links from here. */
export function Field({ label, hint, error, optional, children, className }: FieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <FieldContext.Provider value={{ id, labelId: `${id}-label`, describedBy, invalid: Boolean(error) }}>
      <div className={cn('ux flex min-w-0 flex-col gap-1.5', className)}>
        <label id={`${id}-label`} htmlFor={id} className="flex items-baseline gap-2 text-[13px] font-medium text-fg">
          {label}
          {optional && <span className="text-xs font-normal text-subtle">Optional</span>}
        </label>
        {children}
        {hint && <p id={hintId} className="text-xs leading-5 text-subtle">{hint}</p>}
        {error && <p id={errorId} role="alert" className="text-xs leading-5 text-danger">{error}</p>}
      </div>
    </FieldContext.Provider>
  );
}
