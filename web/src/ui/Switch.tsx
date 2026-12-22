import * as Primitive from '@radix-ui/react-switch';
import type { ComponentProps } from 'react';
import { useFieldControl } from './Field.js';
import { cn } from './cn.js';

/** A toggle. The invisible `before` layer grows the touch target to 44 px without changing the look. */
export function Switch({ className, id, ...rest }: ComponentProps<typeof Primitive.Root>) {
  const { id: fieldId, 'aria-describedby': describedBy } = useFieldControl(id);
  return (
    <Primitive.Root
      id={fieldId}
      aria-describedby={describedBy}
      className={cn(
        'ux ctl relative h-5 w-9 shrink-0 rounded-full bg-surface-3 shadow-[inset_0_0_0_1px_var(--border-strong)] transition-colors duration-200 before:absolute before:-inset-x-1 before:-inset-y-3 before:content-[""] data-[state=checked]:bg-accent disabled:opacity-40',
        className,
      )}
      {...rest}
    >
      <Primitive.Thumb className="block size-4 translate-x-0.5 rounded-full bg-fg shadow-sm transition-transform duration-200 ease-out-ux data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-white" />
    </Primitive.Root>
  );
}
