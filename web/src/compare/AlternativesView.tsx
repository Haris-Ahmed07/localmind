import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { Markdown } from '../chat/Markdown.js';
import { Stats } from '../chat/MessageView.js';
import { ThinkingBlock } from '../chat/ThinkingBlock.js';
import type { StoredAlternative } from '../lib/chatApi.js';
import { cn } from '../ui/cn.js';

/** The answers of the other models of a compare turn. They are closed until the user opens them. */
export function AlternativesView({ alternatives }: { alternatives: StoredAlternative[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  if (alternatives.length === 0) return null;
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="ux -ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 text-[13px] text-subtle transition-colors hover:text-fg md:min-h-8"
      >
        <ChevronRight size={14} aria-hidden="true" className={cn('transition-transform duration-200', open && 'rotate-90')} />
        <span className="font-medium">{alternatives.length === 1 ? '1 other answer' : `${alternatives.length} other answers`}</span>
      </button>
      <div id={id} className="reveal" data-open={open}>
        <div>
          <ul className="mt-1 flex flex-col gap-3" inert={!open}>
            {alternatives.map((alternative) => (
              <li key={alternative.model} className="rounded-lg p-4 shadow-[inset_0_0_0_1px_var(--border)]">
                <h4 className="mb-2 text-[13px] font-semibold">{alternative.model}</h4>
                {alternative.thinking && <ThinkingBlock text={alternative.thinking} seconds={alternative.thinkingSeconds ?? null} active={false} />}
                <Markdown source={alternative.content} sources={alternative.sources} />
                <div className="mt-2"><Stats message={{ role: 'assistant', content: alternative.content, stats: alternative.stats, createdAt: '' }} /></div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
