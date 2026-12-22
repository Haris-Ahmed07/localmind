import { Check, Columns2 } from 'lucide-react';
import { useRef } from 'react';
import type { ModelEntry } from '../chat/useModels.js';
import { cn } from '../ui/cn.js';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import { Tooltip } from '../ui/Tooltip.js';
import { MAX_COMPARE_MODELS, MIN_COMPARE_MODELS, toggleCompareModel } from './compareState.js';

interface Props {
  models: ModelEntry[];
  selected: string[];
  onChange: (models: string[]) => void;
  disabled: boolean;
  /** The + menu opens the picker, so the popover is controlled. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Focus goes here when the popover closes and no chip exists to take it. */
  onRestoreFocus: () => void;
}

/** Pick 2 or 3 models. The next message goes to all of them, one after another. The chip shows while compare is on. */
export function CompareButton({ models, selected, onChange, disabled, open, onOpenChange, onRestoreFocus }: Props) {
  const active = selected.length >= MIN_COMPARE_MODELS;
  const chip = useRef<HTMLButtonElement>(null);
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild>
        <span className="inline-flex empty:-ml-1">
          {active && (
            <Tooltip label="Compare models">
              <PopoverTrigger asChild>
                <button
                  ref={chip}
                  type="button"
                  disabled={disabled}
                  aria-label={`Compare ${selected.length} models. Change the models.`}
                  className="ux hidden h-9 pointer-coarse:h-11 shrink-0 items-center gap-1.5 rounded-sm bg-accent-soft px-2.5 text-[13px] text-accent transition-colors hover:brightness-110 disabled:opacity-50 sm:inline-flex"
                >
                  <Columns2 size={15} aria-hidden="true" />
                  <span className="font-medium">Compare {selected.length}</span>
                </button>
              </PopoverTrigger>
            </Tooltip>
          )}
        </span>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        align="start"
        className="w-[min(calc(100vw-1.5rem),22rem)] p-0"
        onCloseAutoFocus={(event) => {
          // The chip is hidden on phones, so a hidden chip cannot take the focus back.
          if (chip.current?.offsetParent) return;
          event.preventDefault();
          onRestoreFocus();
        }}
      >
        <p className="border-b border-line px-3 py-2.5 text-[12.5px] leading-snug text-muted">
          Choose {MIN_COMPARE_MODELS} or {MAX_COMPARE_MODELS} models. Your next message goes to each one in turn.
        </p>
        <ul role="group" aria-label="Models to compare" className="scroll-soft max-h-72 overflow-y-auto p-1.5">
          {models.map((model) => {
            const checked = selected.includes(model.name);
            const full = !checked && selected.length >= MAX_COMPARE_MODELS;
            return (
              <li key={model.name}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={full}
                  onClick={() => onChange(toggleCompareModel(selected, model.name))}
                  className="ux flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors hover:bg-surface-3 disabled:opacity-40"
                >
                  <span className={cn('grid size-5 shrink-0 place-items-center rounded-[6px]', checked ? 'bg-accent text-accent-fg' : 'shadow-[inset_0_0_0_1px_var(--border-strong)]')} aria-hidden="true">
                    {checked && <Check size={13} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-fg">{model.name}</span>
                  {model.tools && <span className="shrink-0 rounded-[5px] bg-surface-3 px-1.5 py-px text-[10.5px] font-medium text-muted">Tools</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between border-t border-line px-3 py-2 text-[12px] text-subtle">
          <span>{active ? `${selected.length} chosen. Tools run only on models with Tools.` : selected.length === 1 ? 'Choose one more model.' : 'Compare is off.'}</span>
          <button type="button" disabled={selected.length === 0} onClick={() => onChange([])} className="ux min-h-11 rounded-md px-2 font-medium text-muted hover:text-fg disabled:opacity-40 md:min-h-8">Clear</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
