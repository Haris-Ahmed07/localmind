import { Check, ChevronRight, LoaderCircle, Wrench, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { ToolCallRecord } from '../lib/chatApi.js';
import { cn } from '../ui/cn.js';

const FOLLOW_PX = 40;

/** The collapsible row for the model's reasoning. Collapsed by default. A shimmer runs while it streams. */
export function ThinkingBlock({ text, seconds, active }: { text: string; seconds: number | null; active: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const body = useRef<HTMLDivElement>(null);

  // Follow the new reasoning text while the user reads it, unless they scrolled up inside the box.
  useEffect(() => {
    const element = body.current;
    if (open && active && element && element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_PX + 80) element.scrollTop = element.scrollHeight;
  }, [text, open, active]);

  const label = active ? 'Thinking…' : seconds === null ? 'Thought' : `Thought for ${Math.max(1, Math.round(seconds))}s`;
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="ux group -ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-[13px] text-subtle transition-colors hover:text-fg md:min-h-8"
      >
        <ChevronRight size={14} aria-hidden="true" className={cn('transition-transform duration-200', open && 'rotate-90')} />
        <span className={active ? 'shimmer font-medium' : 'font-medium'}>{label}</span>
      </button>
      <div id={id} className="reveal" data-open={open}>
        <div>
          <div
            ref={body}
            tabIndex={open ? 0 : -1}
            className="scroll-soft ml-1.5 mt-1 max-h-64 overflow-y-auto whitespace-pre-wrap border-l border-line-strong pl-4 pr-2 text-[13px] leading-relaxed text-muted"
          >
            {text}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A tool call as a compact chip. It opens to show the arguments and the result. */
export function ToolChip({ call }: { call: ToolCallRecord }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const pending = call.result === '';
  const Status = pending ? LoaderCircle : call.ok ? Check : X;
  return (
    <div className="mb-2.5">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className={cn(
          'ux inline-flex min-h-11 items-center gap-2 rounded-sm px-3 text-[12.5px] shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:bg-surface-2 md:min-h-8',
          call.ok ? 'text-muted' : 'text-warn',
        )}
      >
        <Wrench size={13} aria-hidden="true" />
        <span className="font-mono text-[12px] text-fg">{call.name}</span>
        <Status size={13} aria-hidden="true" className={cn(pending && 'animate-spin text-accent', !pending && call.ok && 'text-ok')} />
        <span className="sr-only">{pending ? 'running' : call.ok ? 'done' : 'failed'}</span>
        <ChevronRight size={13} aria-hidden="true" className={cn('transition-transform duration-200', open && 'rotate-90')} />
      </button>
      <div id={id} className="reveal" data-open={open}>
        <div>
          <div className="ml-1.5 mt-2 space-y-2 border-l border-line-strong pl-4 text-[12px] text-muted">
            <div>
              <div className="mb-1 text-[11px] text-subtle">Arguments</div>
              <pre className="scroll-soft max-h-40 overflow-auto font-mono leading-relaxed">{JSON.stringify(call.arguments, null, 2)}</pre>
            </div>
            {!pending && (
              <div>
                <div className="mb-1 text-[11px] text-subtle">Result</div>
                <pre className="scroll-soft max-h-52 overflow-auto font-mono leading-relaxed">{call.result}</pre>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
