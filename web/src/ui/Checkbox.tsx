import * as Primitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useFieldControl } from './Field.js';
import { cn } from './cn.js';

interface CheckboxProps extends Omit<Primitive.CheckboxProps, 'children'> {
  label?: ReactNode;
  description?: ReactNode;
}

/** A checkbox with an optional label. Clicking the label toggles it. Use `checked="indeterminate"` for a mixed state. */
export function Checkbox({ label, description, className, id, ...rest }: CheckboxProps) {
  const own = useId();
  const { id: fieldId, 'aria-describedby': fieldDescribedBy } = useFieldControl(id);
  const boxId = fieldId ?? own;
  const descId = description ? `${boxId}-desc` : undefined;
  return (
    <div className={cn('ux flex min-h-9 items-start gap-2.5 pointer-coarse:min-h-11', className)}>
      <Primitive.Root
        id={boxId}
        aria-describedby={descId ?? fieldDescribedBy}
        className="ctl relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-xs bg-surface-2 text-accent-fg shadow-[inset_0_0_0_1px_var(--border-strong)] transition-colors duration-150 before:absolute before:-inset-2 before:content-[''] hover:shadow-[inset_0_0_0_1px_var(--fg-subtle)] data-[state=checked]:bg-accent data-[state=checked]:shadow-none data-[state=indeterminate]:bg-accent data-[state=indeterminate]:shadow-none disabled:opacity-40"
        {...rest}
      >
        <Primitive.Indicator>
          {rest.checked === 'indeterminate' ? <Minus size={14} strokeWidth={3} aria-hidden="true" /> : <Check size={14} strokeWidth={3} aria-hidden="true" />}
        </Primitive.Indicator>
      </Primitive.Root>
      {label && (
        <div className="min-w-0 pt-px">
          <label htmlFor={boxId} className="block cursor-pointer text-sm leading-5 text-fg">{label}</label>
          {description && <p id={descId} className="text-xs leading-5 text-subtle">{description}</p>}
        </div>
      )}
    </div>
  );
}
