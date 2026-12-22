import type { ComponentProps, ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from './cn.js';

/** A layered surface with a hairline border. Compose it with the slot parts below. */
export function Card({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('ux min-w-0 rounded-lg bg-surface shadow-[inset_0_0_0_1px_var(--border)]', className)} {...rest} />;
}

export function CardHeader({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap items-start gap-x-4 gap-y-2 px-4 pt-4 md:px-5 md:pt-5', className)} {...rest} />;
}

/** The title and description sit together, so the actions can sit at the end of the row. */
export function CardHeading({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <div className="min-w-0 flex-1">
      <CardTitle>{title}</CardTitle>
      {description && <CardDescription>{description}</CardDescription>}
    </div>
  );
}

export function CardTitle({ className, ...rest }: ComponentProps<'h3'>) {
  return <h3 className={cn('text-[15px] font-semibold leading-6 tracking-[-0.01em] text-fg', className)} {...rest} />;
}

export function CardDescription({ className, ...rest }: ComponentProps<'p'>) {
  return <p className={cn('mt-0.5 text-[13px] leading-5 text-muted', className)} {...rest} />;
}

export function CardActions({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('flex shrink-0 items-center gap-2', className)} {...rest} />;
}

export function CardBody({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('min-w-0 p-4 md:p-5', className)} {...rest} />;
}

export function CardFooter({ className, ...rest }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-wrap items-center justify-end gap-2 border-t border-line px-4 py-3 md:px-5', className)} {...rest} />;
}

interface SectionProps {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A titled group on a page. The heading is not boxed; put Cards inside. */
export function Section({ title, description, actions, children, className }: SectionProps) {
  return (
    <section className={cn('ux min-w-0', className)}>
      <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-medium tracking-[-0.01em] text-fg font-display">{title}</h2>
          {description && <p className="mt-0.5 max-w-prose text-[13px] leading-5 text-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export interface StatDelta {
  value: string;
  direction: 'up' | 'down' | 'flat';
  /** Colors the delta. `good` is green, `bad` is red. Default `neutral`. */
  tone?: 'good' | 'bad' | 'neutral';
}

const DELTA_TONE = { good: 'text-ok', bad: 'text-danger', neutral: 'text-muted' } as const;
const DELTA_ICON = { up: ArrowUpRight, down: ArrowDownRight, flat: Minus } as const;

interface StatProps {
  label: string;
  value: ReactNode;
  unit?: string;
  delta?: StatDelta;
  hint?: ReactNode;
  className?: string;
}

/** A KPI tile. Numbers use tabular figures, so a row of tiles lines up. */
export function Stat({ label, value, unit, delta, hint, className }: StatProps) {
  const DeltaIcon = delta ? DELTA_ICON[delta.direction] : null;
  return (
    <Card className={cn('flex flex-col gap-1.5 p-4 md:p-5', className)}>
      <p className="label-caps text-muted">{label}</p>
      <p className="flex items-baseline gap-1.5 font-mono text-2xl font-medium tabular-nums tracking-[-0.02em] text-fg md:text-[28px] md:leading-9">
        {value}
        {unit && <span className="text-sm font-normal text-subtle">{unit}</span>}
      </p>
      {(delta || hint) && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-subtle">
          {delta && DeltaIcon && (
            <span className={cn('inline-flex items-center gap-0.5 font-medium tabular-nums', DELTA_TONE[delta.tone ?? 'neutral'])}>
              <DeltaIcon size={14} aria-hidden="true" />
              {delta.value}
            </span>
          )}
          {hint}
        </p>
      )}
    </Card>
  );
}
