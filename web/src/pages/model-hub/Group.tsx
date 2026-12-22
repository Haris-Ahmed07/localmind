import type { ReactNode } from 'react';

interface Props {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

/** A titled group. It uses h3 because the legacy wrapper still hides every h2. */
export function Group({ title, description, actions, children }: Props) {
  return (
    <section className="ux min-w-0">
      <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-medium tracking-[-0.01em] text-fg">{title}</h3>
          {description && <p className="mt-0.5 max-w-prose text-[13px] leading-5 text-muted">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
