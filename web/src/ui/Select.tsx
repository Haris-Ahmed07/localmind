import * as Primitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { controlClass, controlSize, useFieldControl } from './Field.js';
import { cn } from './cn.js';

export interface SelectOption {
  /** Radix does not allow an empty string as a value. */
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  /** Needed when the Select is not inside a Field. */
  'aria-label'?: string;
  className?: string;
}

export function Select({ value, onValueChange, options, placeholder = 'Select…', disabled, id, className, 'aria-label': ariaLabel }: SelectProps) {
  const { id: fieldId, labelId, 'aria-describedby': describedBy, 'aria-invalid': invalid } = useFieldControl(id);
  return (
    <Primitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <Primitive.Trigger
        id={fieldId}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabel ? undefined : labelId}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className={cn('ux flex items-center justify-between gap-2 text-left', controlClass, controlSize, 'data-[placeholder]:text-subtle', className)}
      >
        <span className="min-w-0 truncate">
          <Primitive.Value placeholder={placeholder} />
        </span>
        <Primitive.Icon asChild>
          <ChevronDown size={16} aria-hidden="true" className="text-subtle" />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content position="popper" sideOffset={6} collisionPadding={12} className="ux anim-pop z-[70] overflow-hidden rounded-lg border border-line-strong bg-surface-2 text-sm text-fg shadow-lg">
          <Primitive.Viewport className="select-viewport scroll-soft overflow-y-auto p-1">
            {options.map((option) => (
              <Primitive.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className="relative flex min-h-9 cursor-pointer select-none items-center rounded-sm py-1.5 pl-2.5 pr-8 text-[13px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-surface-3 pointer-coarse:min-h-11 pointer-coarse:text-base"
              >
                <Primitive.ItemText>{option.label}</Primitive.ItemText>
                <Primitive.ItemIndicator className="absolute right-2.5">
                  <Check size={14} aria-hidden="true" className="text-accent" />
                </Primitive.ItemIndicator>
              </Primitive.Item>
            ))}
          </Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
