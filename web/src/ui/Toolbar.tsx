import type { ComponentProps } from 'react';
import { cn } from './cn.js';

/** The action row of a page: filters on the left, buttons on the right. It wraps on a phone. */
export function Toolbar({ className, ...rest }: ComponentProps<'div'>) {
  return <div role="toolbar" className={cn('ux flex flex-wrap items-center gap-2', className)} {...rest} />;
}

/** Pushes the items after it to the end of the row. */
export function ToolbarSpacer() {
  return <div aria-hidden="true" className="hidden flex-1 sm:block" />;
}
