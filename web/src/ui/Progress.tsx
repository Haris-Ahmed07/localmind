import { cn } from './cn.js';

interface ProgressProps {
  /** 0 to 100. Leave it out for an indeterminate bar. */
  value?: number;
  'aria-label': string;
  className?: string;
}

export function Progress({ value, className, 'aria-label': ariaLabel }: ProgressProps) {
  const indeterminate = value === undefined;
  const clamped = indeterminate ? 0 : Math.min(100, Math.max(0, value));
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      className={cn('ux h-1.5 w-full overflow-hidden rounded-full bg-surface-3 shadow-[inset_0_0_0_1px_var(--border)]', className)}
    >
      <div
        className={cn('h-full rounded-full bg-accent', indeterminate ? 'progress-indeterminate' : 'transition-[width] duration-300 ease-out-ux')}
        style={indeterminate ? undefined : { width: `${clamped}%` }}
      />
    </div>
  );
}

/** A pulsing placeholder. Size it with classes: `<Skeleton className="h-4 w-32" />`. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('ux animate-pulse rounded-sm bg-surface-3', className)} />;
}
