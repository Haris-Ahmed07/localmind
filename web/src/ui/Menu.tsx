import * as Primitive from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from './cn.js';

export const Menu = Primitive.Root;
export const MenuTrigger = Primitive.Trigger;

export function MenuContent({ className, sideOffset = 6, collisionPadding = 12, ...rest }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn('ux anim-pop z-50 min-w-40 rounded-lg border border-line-strong bg-surface-2 p-1 text-sm text-fg shadow-lg outline-none', className)}
        {...rest}
      />
    </Primitive.Portal>
  );
}

export function MenuItem({ className, danger, ...rest }: ComponentProps<typeof Primitive.Item> & { danger?: boolean }) {
  return (
    <Primitive.Item
      className={cn(
        'flex min-h-9 cursor-pointer select-none items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[13px] outline-none transition-colors data-[highlighted]:bg-surface-3',
        danger ? 'text-danger data-[highlighted]:bg-danger-soft' : 'text-fg',
        className,
      )}
      {...rest}
    />
  );
}

/** A toggle row. A check shows on the right while it is on. */
export function MenuCheckboxItem({ className, children, ...rest }: ComponentProps<typeof Primitive.CheckboxItem>) {
  return (
    <Primitive.CheckboxItem
      className={cn(
        'flex min-h-9 cursor-pointer select-none items-center gap-2.5 rounded-sm px-2.5 py-1.5 text-[13px] text-fg outline-none transition-colors data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 data-[highlighted]:bg-surface-3',
        className,
      )}
      {...rest}
    >
      {children}
      <Primitive.ItemIndicator className="ml-auto text-accent">
        <Check size={15} aria-hidden="true" />
      </Primitive.ItemIndicator>
    </Primitive.CheckboxItem>
  );
}

export const MenuSeparator = ({ className }: { className?: string }) => <Primitive.Separator className={cn('my-1 h-px bg-line', className)} />;
