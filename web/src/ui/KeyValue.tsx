import type { ReactNode } from 'react';
import { cn } from './cn.js';

export interface KeyValueItem {
  label: string;
  value: ReactNode;
  /** Use the mono font, for ids, paths and hashes. */
  mono?: boolean;
}

/** A definition list. Label and value sit side by side on wide screens and stack on a phone. */
export function KeyValue({ items, className }: { items: KeyValueItem[]; className?: string }) {
  return (
    <dl className={cn('ux m-0 divide-y divide-line text-[13px]', className)}>
      {items.map((item) => (
        <div key={item.label} className="grid gap-0.5 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(7rem,11rem)_1fr] sm:gap-4">
          <dt className="text-muted">{item.label}</dt>
          <dd className={cn('m-0 min-w-0 break-words text-fg', item.mono && 'font-mono text-xs leading-5')}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
