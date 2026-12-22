import { Minimize2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatNumber } from '../lib/format.js';
import { cn } from '../ui/cn.js';
import { Popover, PopoverAnchor, PopoverContent } from '../ui/Popover.js';

interface Props {
  usedTokens: number;
  numCtx: number;
  compactions: number;
  busy: boolean;
  canCompact: boolean;
  onCompact: () => void;
  /** Extra line for the draft that is being typed. */
  draftChars: number;
  draftTokens: number;
}

const HOVER_CLOSE_MS = 160;
const RADIUS = 9;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const shortSize = (tokens: number): string => (tokens >= 1024 ? `${formatNumber(tokens / 1024, tokens % 1024 === 0 ? 0 : 1)}k` : String(tokens));

/** A small ring for the context use. Hover or tap shows the details and the "Compact now" action. */
export function ContextRing({ usedTokens, numCtx, compactions, busy, canCompact, onCompact, draftChars, draftTokens }: Props) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const percent = Math.min(100, Math.round((usedTokens / numCtx) * 100));
  const warn = percent >= 75;

  const hover = (inside: boolean, event: { pointerType: string }): void => {
    if (event.pointerType !== 'mouse') return;
    if (timer.current) clearTimeout(timer.current);
    if (inside) setOpen(true);
    else timer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_MS);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <button
          type="button"
          data-testid="context-meter"
          aria-label={`Context ${percent} percent of ${shortSize(numCtx)} tokens used. Show details.`}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          onPointerEnter={(event) => hover(true, event)}
          onPointerLeave={(event) => hover(false, event)}
          className="ux hidden size-9 pointer-coarse:size-11 place-items-center rounded-sm transition-colors hover:bg-surface-3 sm:grid"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" className="-rotate-90">
            <circle cx="12" cy="12" r={RADIUS} fill="none" stroke="var(--border-strong)" strokeWidth="2.25" />
            <circle
              cx="12" cy="12" r={RADIUS} fill="none" strokeWidth="2.25" strokeLinecap="round"
              stroke={warn ? 'var(--warn)' : 'var(--accent)'}
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - Math.max(percent, usedTokens > 0 ? 3 : 0) / 100)}
              style={{ transition: 'stroke-dashoffset 400ms var(--ease), stroke 200ms' }}
            />
          </svg>
        </button>
      </PopoverAnchor>
      <PopoverContent
        side="top"
        align="end"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={(event) => hover(true, event)}
        onPointerLeave={(event) => hover(false, event)}
        className="w-64 p-3"
      >
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] font-medium">Context</span>
          <span className={cn('text-[13px] tabular-nums', warn ? 'text-warn' : 'text-muted')}>{percent}%</span>
        </div>
        <p className="mt-0.5 text-[12px] tabular-nums text-muted">{usedTokens.toLocaleString()} of {numCtx.toLocaleString()} tokens used</p>
        {draftChars > 0 && <p className="mt-0.5 text-[12px] tabular-nums text-subtle">Draft: {draftChars} characters, about {draftTokens} tokens</p>}
        {compactions > 0 && <p className="mt-0.5 text-[12px] text-subtle">Summarized {compactions}x</p>}
        <button
          type="button"
          disabled={busy || !canCompact}
          onClick={() => {
            setOpen(false);
            onCompact();
          }}
          title="Summarize the older messages now (or type /compact)"
          className="ux mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-md bg-surface-3 text-[13px] font-medium transition-colors hover:bg-surface-3/70 disabled:opacity-40 md:h-9"
        >
          <Minimize2 size={14} aria-hidden="true" />
          Compact now
        </button>
      </PopoverContent>
    </Popover>
  );
}
