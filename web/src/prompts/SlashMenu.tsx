import { useEffect, useRef } from 'react';
import { cn } from '../ui/cn.js';
import type { SlashMenu as SlashMenuState } from './useSlashMenu.js';

export const SLASH_LIST_ID = 'slash-list';
export const slashOptionId = (index: number): string => `slash-opt-${index}`;

/** The list above the composer. A mouse down must not take the focus from the text box, so the caret stays. */
export function SlashMenu({ menu }: { menu: SlashMenuState }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`#${slashOptionId(menu.active)}`)?.scrollIntoView({ block: 'nearest' });
  }, [menu.active]);

  if (!menu.open) return null;
  return (
    <ul
      ref={list}
      id={SLASH_LIST_ID}
      role="listbox"
      aria-label="Commands and prompts"
      className="ux anim-pop scroll-soft absolute inset-x-0 bottom-full z-20 mb-2 max-h-64 overflow-y-auto rounded-lg border border-line-strong bg-surface-2 p-1.5 shadow-lg"
    >
      {menu.items.map((item, index) => (
        <li key={item.id} id={slashOptionId(index)} role="option" aria-selected={index === menu.active}>
          <button
            type="button"
            tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => menu.pick(item)}
            onPointerMove={() => menu.setActive(index)}
            className={cn('ux flex min-h-12 w-full flex-col justify-center gap-0.5 rounded-md px-3 py-1.5 text-left transition-colors', index === menu.active ? 'bg-surface-3' : 'hover:bg-surface-3')}
          >
            <span className="flex items-baseline gap-2">
              <span className="font-mono text-[13px] font-medium text-accent">{item.command}</span>
              <span className="min-w-0 truncate text-[13px] text-fg">{item.label}</span>
            </span>
            <span className="truncate text-[12px] text-subtle">{item.description}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
