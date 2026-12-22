import { PanelLeft } from 'lucide-react';
import type { ReactNode } from 'react';

interface Props {
  title: string;
  description: string;
  /** The page's primary action, if it has one. */
  action?: ReactNode;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
}

/** The header of every tool page: a title, one line of help and room for the primary action. */
export function PageHeader({ title, description, action, sidebarOpen, onOpenSidebar }: Props) {
  return (
    <div className="ux mx-auto flex w-full max-w-[1200px] items-start gap-3 px-4 pb-6 pt-4 md:px-8 md:pt-10">
      {!sidebarOpen && (
        <button type="button" onClick={onOpenSidebar} aria-label="Open sidebar" className="ux -ml-2 grid size-11 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg md:mt-0.5 md:size-9">
          <PanelLeft size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className="font-display text-[1.75rem] font-normal leading-tight tracking-[-0.02em] md:text-4xl">{title}</h1>
        <p className="mt-1.5 max-w-prose text-sm text-muted">{description}</p>
      </div>
      {action}
    </div>
  );
}
