import * as Radio from '@radix-ui/react-radio-group';
import * as Toggle from '@radix-ui/react-toggle-group';
import { useId, type ReactNode } from 'react';
import { cn } from './cn.js';

export interface ChoiceOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

interface RadioGroupProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ChoiceOption[];
  'aria-label': string;
  orientation?: 'vertical' | 'horizontal';
  className?: string;
}

/** Radio buttons with a label and an optional description each. For two to four short choices use Segmented. */
export function RadioGroup({ value, onValueChange, options, orientation = 'vertical', className, 'aria-label': ariaLabel }: RadioGroupProps) {
  const base = useId();
  return (
    <Radio.Root value={value} onValueChange={onValueChange} aria-label={ariaLabel} orientation={orientation} className={cn('ux flex gap-x-5 gap-y-1', orientation === 'vertical' ? 'flex-col' : 'flex-wrap', className)}>
      {options.map((option) => {
        const id = `${base}-${option.value}`;
        return (
          <div key={option.value} className="flex min-h-9 items-start gap-2.5 pointer-coarse:min-h-11">
            <Radio.Item
              id={id}
              value={option.value}
              disabled={option.disabled}
              className="ctl relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-surface-2 shadow-[inset_0_0_0_1px_var(--border-strong)] transition-colors before:absolute before:-inset-2 before:content-[''] hover:shadow-[inset_0_0_0_1px_var(--fg-subtle)] data-[state=checked]:bg-accent data-[state=checked]:shadow-none disabled:opacity-40"
            >
              <Radio.Indicator className="size-2 rounded-full bg-accent-fg" />
            </Radio.Item>
            <div className={cn('min-w-0 pt-px', option.disabled && 'opacity-40')}>
              <label htmlFor={id} className="block cursor-pointer text-sm leading-5 text-fg">{option.label}</label>
              {option.description && <p className="text-xs leading-5 text-subtle">{option.description}</p>}
            </div>
          </div>
        );
      })}
    </Radio.Root>
  );
}

interface SegmentedProps {
  value: string;
  onValueChange: (value: string) => void;
  options: ChoiceOption[];
  'aria-label': string;
  /** Stretch to the full width and share it equally. */
  fill?: boolean;
  className?: string;
}

/** A pill-shaped single choice, like a view switcher. One option is always selected. */
export function Segmented({ value, onValueChange, options, fill, className, 'aria-label': ariaLabel }: SegmentedProps) {
  return (
    <Toggle.Root
      type="single"
      value={value}
      // Clicking the active item sends an empty value. A segmented control must keep one selected.
      onValueChange={(next) => next && onValueChange(next)}
      aria-label={ariaLabel}
      className={cn('ux inline-flex max-w-full gap-0.5 overflow-x-auto rounded-md bg-surface-2 p-0.5 shadow-[inset_0_0_0_1px_var(--border)] scroll-soft', fill && 'flex w-full', className)}
    >
      {options.map((option) => (
        <Toggle.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className={cn(
            'ctl inline-flex h-8 items-center justify-center whitespace-nowrap rounded-sm px-3 text-[13px] font-medium text-muted transition-[background-color,color,box-shadow] duration-150 hover:text-fg pointer-coarse:h-10 data-[state=on]:bg-surface-3 data-[state=on]:text-fg data-[state=on]:shadow-[inset_0_0_0_1px_var(--border-strong)] disabled:opacity-40',
            fill && 'flex-1',
          )}
        >
          {option.label}
        </Toggle.Item>
      ))}
    </Toggle.Root>
  );
}
