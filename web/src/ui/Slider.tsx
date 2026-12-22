import * as Primitive from '@radix-ui/react-slider';
import { useFieldControl } from './Field.js';
import { cn } from './cn.js';

interface SliderProps {
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  /** Formats the readout, for example `(v) => `${v}%``. */
  format?: (value: number) => string;
  id?: string;
  /** Needed when the Slider is not inside a Field. */
  'aria-label'?: string;
  className?: string;
}

/** A single-value slider with a live readout at the end of the row. */
export function Slider({ value, onValueChange, min, max, step = 1, disabled, format, id, className, 'aria-label': ariaLabel }: SliderProps) {
  const { id: fieldId, labelId, 'aria-describedby': describedBy } = useFieldControl(id);
  return (
    <div className={cn('ux flex items-center gap-3', className)}>
      <Primitive.Root
        value={[value]}
        onValueChange={([next]) => next !== undefined && onValueChange(next)}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        className="relative flex h-9 min-w-0 flex-1 touch-none select-none items-center pointer-coarse:h-11"
      >
        <Primitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-surface-3 shadow-[inset_0_0_0_1px_var(--border)]">
          <Primitive.Range className="absolute h-full bg-accent" />
        </Primitive.Track>
        <Primitive.Thumb
          id={fieldId}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabel ? undefined : labelId}
          aria-describedby={describedBy}
          className="ctl block size-5 rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/0.45),0_0_0_1px_var(--border-strong)] transition-transform duration-150 hover:scale-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] active:scale-95 data-[disabled]:opacity-40 pointer-coarse:size-6"
        />
      </Primitive.Root>
      <output className="min-w-10 text-right text-[13px] tabular-nums text-muted" htmlFor={fieldId}>
        {format ? format(value) : value}
      </output>
    </div>
  );
}
