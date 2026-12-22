import * as Primitive from '@radix-ui/react-popover';
import type { ComponentProps } from 'react';
import { cn } from './cn.js';

export const Popover = Primitive.Root;
export const PopoverTrigger = Primitive.Trigger;
export const PopoverAnchor = Primitive.Anchor;

/** A floating panel. The `ux` class brings the scoped reset into the portal. */
export function PopoverContent({ className, sideOffset = 8, collisionPadding = 12, ...rest }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'ux anim-pop z-50 max-h-[min(var(--radix-popover-content-available-height),32rem)] w-72 overflow-y-auto rounded-lg border border-line-strong bg-surface-2 p-1.5 text-sm text-fg shadow-lg outline-none scroll-soft',
          className,
        )}
        {...rest}
      />
    </Primitive.Portal>
  );
}
