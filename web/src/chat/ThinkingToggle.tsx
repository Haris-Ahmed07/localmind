import { Brain, Lock } from 'lucide-react';
import { ALWAYS_THINKS_HINT, type ThinkingMode } from '../lib/thinkingMode.js';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.js';

interface Props {
  mode: ThinkingMode;
  on: boolean;
  onChange: (value: boolean) => void;
}

/** The chip that shows thinking state next to the + menu. none: hidden. optional: shown while on; click turns it off. always: a locked "Thinks" chip that explains itself. The + menu turns it on. */
export function ThinkingToggle({ mode, on, onChange }: Props) {
  if (mode === 'none' || (mode === 'optional' && !on)) return null;

  if (mode === 'always') {
    return (
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={ALWAYS_THINKS_HINT}
            aria-label={`Thinks. ${ALWAYS_THINKS_HINT}`}
            className="ux hidden h-9 pointer-coarse:h-11 items-center gap-1.5 rounded-sm bg-surface-2 px-2.5 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:bg-surface-3 sm:inline-flex"
          >
            <Brain size={15} aria-hidden="true" />
            <span className="font-medium">Thinks</span>
            <Lock size={11} aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="w-64 p-3 text-[13px] leading-snug text-muted">{ALWAYS_THINKS_HINT}</PopoverContent>
      </Popover>
    );
  }

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Thinking"
      title={on ? 'Thinking is on. The model reasons before it answers.' : 'Thinking is off. Turn it on for harder questions.'}
      onClick={() => onChange(!on)}
      className="ux hidden h-9 pointer-coarse:h-11 items-center gap-1.5 rounded-sm bg-accent-soft px-2.5 text-[13px] text-accent transition-colors hover:brightness-110 sm:inline-flex"
    >
      <Brain size={15} aria-hidden="true" />
      <span className="font-medium">Think</span>
      <span className="sr-only">on</span>
    </button>
  );
}
