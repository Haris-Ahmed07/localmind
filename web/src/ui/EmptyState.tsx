import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn.js';

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  text?: ReactNode;
  /** Usually one Button. */
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, text, action, className }: EmptyStateProps) {
  return (
    <div className={cn('ux flex flex-col items-center px-6 py-12 text-center', className)}>
      {Icon && (
        <span className="mb-4 grid size-11 place-items-center rounded-lg bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--border)]">
          <Icon size={20} strokeWidth={1.6} aria-hidden="true" />
        </span>
      )}
      <p className="text-[15px] font-semibold text-fg">{title}</p>
      {text && <p className="mt-1 max-w-sm text-[13px] leading-5 text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
