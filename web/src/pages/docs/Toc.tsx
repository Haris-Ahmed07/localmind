import { useEffect, useState } from 'react';
import { cn } from '../../ui/index.js';

export interface TocItem {
  id: string;
  label: string;
  level?: 2 | 3;
}

/** The id of the heading that is nearest to the top of the page. */
function useActiveId(items: readonly TocItem[]): string | null {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const elements = items.map((item) => document.getElementById(item.id)).filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: '0px 0px -70% 0px' },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [items]);
  return active;
}

// A normal link (#id) would change the hash route, so the Toc scrolls by script.
function scrollToId(id: string): void {
  document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

/** A sticky table of contents. It shows on desktop only. */
export function Toc({ items }: { items: readonly TocItem[] }) {
  const active = useActiveId(items);
  if (items.length === 0) return null;
  return (
    <nav aria-label="On this page" className="ux sticky top-6 hidden max-h-[calc(100dvh-3rem)] w-56 shrink-0 self-start overflow-y-auto lg:block scroll-soft">
      <p className="mb-2 px-3 text-xs font-medium text-subtle">On this page</p>
      <ul className="m-0 flex list-none flex-col gap-0.5 border-l border-line p-0">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => scrollToId(item.id)}
              aria-current={active === item.id ? 'location' : undefined}
              className={cn(
                'ctl -ml-px block w-full border-l py-1.5 pr-2 text-left text-[13px] leading-5 transition-colors hover:text-fg',
                item.level === 3 ? 'pl-6' : 'pl-3',
                active === item.id ? 'border-accent text-fg' : 'border-transparent text-muted',
              )}
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
