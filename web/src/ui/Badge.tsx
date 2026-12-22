import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn.js';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

const DOT_TONE: Record<Tone, string> = {
  neutral: 'bg-subtle',
  accent: 'bg-accent',
  success: 'bg-ok',
  warning: 'bg-warn',
  danger: 'bg-danger',
};

const badgeVariants = cva('ux inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xs px-2 text-xs font-medium leading-none', {
  variants: {
    tone: {
      neutral: 'bg-surface-3 text-muted shadow-[inset_0_0_0_1px_var(--border)]',
      accent: 'bg-accent-soft text-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--accent)_30%,transparent)]',
      success: 'bg-ok/10 text-ok shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ok)_30%,transparent)]',
      warning: 'bg-warn/10 text-warn shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]',
      danger: 'bg-danger-soft text-danger shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--danger)_30%,transparent)]',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {
  /** Shows a colored dot before the text. */
  dot?: boolean;
}

export function Badge({ className, tone = 'neutral', dot, children, ...rest }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...rest}>
      {dot && <span aria-hidden="true" className={cn('size-1.5 rounded-full', DOT_TONE[tone ?? 'neutral'])} />}
      {children}
    </span>
  );
}

interface StatusDotProps {
  tone?: Tone;
  /** A slow pulse for a live state. */
  pulse?: boolean;
  /** Text for screen readers. A dot alone carries no meaning. */
  label: string;
  className?: string;
}

export function StatusDot({ tone = 'neutral', pulse, label, className }: StatusDotProps) {
  return (
    <span role="img" aria-label={label} className={cn('relative inline-flex size-2 shrink-0', className)}>
      {pulse && <span className={cn('absolute inset-0 animate-ping rounded-full opacity-50', DOT_TONE[tone])} />}
      <span className={cn('relative size-2 rounded-full', DOT_TONE[tone])} />
    </span>
  );
}
