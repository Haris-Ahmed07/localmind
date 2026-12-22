import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { controlClass, controlSize, useFieldControl } from './Field.js';
import { cn } from './cn.js';
import { clampNumber, parseNumber } from './number.js';

export function Input({ className, id, ...rest }: ComponentProps<'input'>) {
  const { id: fieldId, 'aria-describedby': describedBy, 'aria-invalid': invalid } = useFieldControl(id);
  return <input id={fieldId} aria-describedby={describedBy} aria-invalid={invalid} className={cn('ux', controlClass, controlSize, className)} {...rest} />;
}

interface NumberInputProps extends Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'min' | 'max' | 'step' | 'type'> {
  /** `null` means the field is empty. */
  value: number | null;
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
}

/** A number field. You can type freely; the value is rounded to `step` and clamped to `min`/`max` on blur and Enter. */
export function NumberInput({ value, onChange, min, max, step, className, id, onBlur, onKeyDown, ...rest }: NumberInputProps) {
  const { id: fieldId, 'aria-describedby': describedBy, 'aria-invalid': invalid } = useFieldControl(id);
  const [draft, setDraft] = useState(value === null ? '' : String(value));

  // Follow outside changes (a reset, a preset), but do not fight the user while they type.
  useEffect(() => {
    setDraft((old) => (parseNumber(old, {}) === value ? old : value === null ? '' : String(value)));
  }, [value]);

  const commit = (): void => {
    const next = parseNumber(draft, { min, max, step });
    setDraft(next === null ? '' : String(next));
    if (next !== value) onChange(next);
  };

  return (
    <input
      {...rest}
      id={fieldId}
      type="number"
      inputMode={step !== undefined && !Number.isInteger(step) ? 'decimal' : 'numeric'}
      min={min}
      max={max}
      step={step}
      value={draft}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      className={cn('ux tabular-nums', controlClass, controlSize, className)}
      onChange={(event) => {
        setDraft(event.target.value);
        // Arrow keys and the spinner are already inside the bounds, so they apply at once.
        const parsed = parseNumber(event.target.value, {});
        if (parsed !== null && clampNumber(parsed, { min, max }) === parsed) onChange(parsed);
      }}
      onBlur={(event) => {
        commit();
        onBlur?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        onKeyDown?.(event);
      }}
    />
  );
}

/** A textarea that grows with its text, up to `maxRows`. */
export function Textarea({ className, id, value, onChange, rows = 3, maxRows = 12, ...rest }: ComponentProps<'textarea'> & { maxRows?: number }) {
  const { id: fieldId, 'aria-describedby': describedBy, 'aria-invalid': invalid } = useFieldControl(id);
  const ref = useRef<HTMLTextAreaElement>(null);

  const grow = useCallback((): void => {
    const el = ref.current;
    if (!el) return;
    const lineHeight = parseFloat(getComputedStyle(el).lineHeight) || 24;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, lineHeight * maxRows + 16)}px`;
  }, [maxRows]);

  useLayoutEffect(grow, [grow, value]);

  return (
    <textarea
      {...rest}
      ref={ref}
      id={fieldId}
      rows={rows}
      value={value}
      onChange={onChange}
      onInput={grow}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      className={cn('ux scroll-soft min-h-20 py-2 leading-6', controlClass, className)}
    />
  );
}
