import { Check, ChevronDown, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBytes } from '../lib/format.js';
import { cn } from '../ui/cn.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';
import type { ModelEntry } from './useModels.js';

function Tag({ children }: { children: string }) {
  return <span className="rounded-[5px] bg-surface-3 px-1.5 py-px text-[10.5px] font-medium leading-4 text-muted">{children}</span>;
}

function LoadedDot({ loaded }: { loaded: boolean }) {
  return (
    <span
      className={cn('size-1.5 shrink-0 rounded-full', loaded ? 'bg-ok ' : 'bg-transparent shadow-[inset_0_0_0_1px_var(--border-strong)]')}
      role="img"
      aria-label={loaded ? 'Loaded in memory' : 'Not loaded'}
    />
  );
}

interface Props {
  models: ModelEntry[];
  value: string;
  onChange: (name: string) => void;
}

/** A searchable model list. Each row shows size, MoE, vision, thinking and a dot for a model that is loaded now. */
export function ModelPicker({ models, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const current = models.find((m) => m.name === value);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? models.filter((m) => m.name.toLowerCase().includes(needle)) : models;
  }, [models, query]);

  const choose = (name: string): void => {
    onChange(name);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery('');
          setActive(Math.max(0, models.findIndex((m) => m.name === value)));
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Model: ${value || 'none'}. Change model.`}
          disabled={models.length === 0}
          className="ux inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 rounded-sm px-3 text-[13px] text-muted transition-colors hover:bg-surface-3 hover:text-fg data-[state=open]:bg-surface-3 data-[state=open]:text-fg disabled:opacity-50 md:h-9"
        >
          {current && <LoadedDot loaded={current.loaded} />}
          <span className="truncate font-medium">{value || 'No model'}</span>
          <ChevronDown size={13} aria-hidden="true" className="shrink-0 opacity-70" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-[min(92vw,24rem)] p-0">
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={15} className="text-subtle" aria-hidden="true" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="model-list"
            aria-activedescendant={filtered[active] ? `model-opt-${active}` : undefined}
            aria-label="Search models"
            placeholder="Search models"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((i) => Math.min(filtered.length - 1, i + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (event.key === 'Enter' && filtered[active]) {
                event.preventDefault();
                choose(filtered[active].name);
              }
            }}
            className="ux h-12 min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-subtle md:h-11 md:text-sm"
          />
        </div>
        <ul id="model-list" role="listbox" aria-label="Models" className="scroll-soft max-h-72 overflow-y-auto p-1.5">
          {filtered.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-subtle">No model matches.</li>}
          {filtered.map((model, index) => (
            <li key={model.name} id={`model-opt-${index}`} role="option" aria-selected={model.name === value}>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => choose(model.name)}
                onPointerMove={() => setActive(index)}
                className={cn('ux flex min-h-12 w-full items-center gap-3 rounded-md px-3 py-2 text-left transition-colors', index === active ? 'bg-surface-3' : 'hover:bg-surface-3')}
              >
                <LoadedDot loaded={model.loaded} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-[13.5px] font-medium text-fg">{model.name}</span>
                    <span className="shrink-0 text-[11.5px] tabular-nums text-subtle">{formatBytes(model.size)}</span>
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1">
                    {model.moe && <Tag>MoE</Tag>}
                    {model.vision && <Tag>Vision</Tag>}
                    {model.thinkingMode === 'optional' && <Tag>Thinking</Tag>}
                    {model.thinkingMode === 'always' && <Tag>Always thinks</Tag>}
                    {model.tools && <Tag>Tools</Tag>}
                  </span>
                </span>
                {model.name === value && <Check size={15} className="shrink-0 text-accent" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
