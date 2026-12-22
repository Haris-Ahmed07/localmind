import { AlertTriangle, Check, LoaderCircle, Square, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { assistantMessage } from '../chat/useChatSession.js';
import { Markdown } from '../chat/Markdown.js';
import { Stats } from '../chat/MessageView.js';
import { SourceChips } from '../chat/SourceChips.js';
import { ThinkingBlock, ToolChip } from '../chat/ThinkingBlock.js';
import { useSmoothText } from '../chat/useSmoothText.js';
import { openSourceFile } from '../lib/agentApi.js';
import type { SourceRef } from '../lib/chatApi.js';
import { errorText } from '../lib/format.js';
import { THINKING_RATE } from '../lib/smoothStream.js';
import { thinkingSeconds } from '../lib/streamState.js';
import { Badge, type Tone } from '../ui/Badge.js';
import { Button } from '../ui/Button.js';
import { cn } from '../ui/cn.js';
import { useToast } from '../ui/Toast.js';
import { canChoose, isBusy, panelAtScroll, type CompareRun, type CompareState, type RunStatus } from './compareState.js';

interface Props {
  state: CompareState;
  onStop: () => void;
  onChoose: (index: number) => void;
  onDiscard: () => void;
}

const STATUS: Record<RunStatus, { label: string; tone: Tone }> = {
  waiting: { label: 'Waiting', tone: 'neutral' },
  running: { label: 'Running', tone: 'accent' },
  done: { label: 'Done', tone: 'success' },
  stopped: { label: 'Stopped', tone: 'warning' },
  error: { label: 'Failed', tone: 'danger' },
};

// Static class names, so Tailwind can see them.
const COLUMNS: Record<number, string> = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-3' };

function Column({ run, onOpenSource, action }: { run: CompareRun; onOpenSource: (source: SourceRef) => void; action: React.ReactNode }) {
  const live = run.status === 'running';
  const mode = !live ? 'off' : run.stream.done ? 'ended' : 'live';
  const content = useSmoothText(run.stream.content, mode);
  const thinking = useSmoothText(run.stream.thinking, mode, THINKING_RATE);
  const started = run.stream.content !== '' || run.stream.thinking !== '' || run.tools.length > 0;
  const seconds = thinkingSeconds(run.stream, performance.now());
  const message = assistantMessage(run.stream, run.stream.stats, run.model, run.tools, run.sources);
  return (
    <section aria-label={`Answer of ${run.model}`} className="flex min-w-0 shrink-0 basis-full snap-center flex-col rounded-lg p-4 shadow-[inset_0_0_0_1px_var(--border)] md:basis-auto">
      <header className="mb-3 flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold">{run.model}</h3>
        <Badge tone={STATUS[run.status].tone} dot>{STATUS[run.status].label}</Badge>
      </header>
      <div className="min-h-24 flex-1">
        {run.stream.thinking !== '' && <ThinkingBlock text={thinking} seconds={seconds} active={live && run.stream.content === ''} />}
        {run.tools.map((call, index) => <ToolChip key={index} call={call} />)}
        {live && !started && (
          <p className="flex items-center gap-2 text-[13px] text-subtle" role="status"><LoaderCircle size={14} className="animate-spin" aria-hidden="true" />Starting the model…</p>
        )}
        {run.status === 'waiting' && <p className="text-[13px] text-subtle">Waits for the model before it. The GPU runs one model at a time.</p>}
        {run.stream.content !== '' && <Markdown source={content} cursor={live} ending={live && run.stream.done} sources={run.sources} onOpenSource={onOpenSource} />}
        {run.error && <p className="flex items-start gap-2 rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{run.error}</p>}
        {run.sources.length > 0 && !live && <SourceChips sources={run.sources} onOpen={onOpenSource} />}
      </div>
      <footer className="mt-3 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2">
        {run.status === 'done' && <Stats message={message} />}
        <span className="ml-auto">{action}</span>
      </footer>
    </section>
  );
}

/** The answers of the chosen models, side by side on a desktop and as swipeable tabs on a phone. */
export function CompareView({ state, onStop, onChoose, onDiscard }: Props) {
  const { toast } = useToast();
  const panels = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const busy = isBusy(state);
  const count = state.runs.length;

  const openSource = (source: SourceRef): void => {
    openSourceFile(source).then(
      (blocked) => { if (blocked) toast({ title: 'The browser blocked the new tab', description: 'The file was downloaded instead.', variant: 'info' }); },
      (reason: unknown) => toast({ title: 'Cannot open the file', description: errorText(reason), variant: 'error' }),
    );
  };
  const show = (index: number): void => {
    const element = panels.current;
    if (element) element.scrollTo({ left: index * element.clientWidth, behavior: 'smooth' });
  };

  return (
    <div className="anim-rise flex min-w-0 flex-col gap-3" role="region" aria-label="Compare models">
      <div role="tablist" aria-label="Models" className="scroll-soft flex gap-1 overflow-x-auto md:hidden">
        {state.runs.map((run, index) => (
          <button
            key={run.model}
            type="button"
            role="tab"
            aria-selected={index === active}
            onClick={() => show(index)}
            className={cn('ux inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition-colors', index === active ? 'bg-surface-3 text-fg' : 'text-muted')}
          >
            <span className={cn('size-1.5 rounded-full', run.status === 'running' ? 'bg-accent' : run.status === 'done' ? 'bg-ok' : run.status === 'error' ? 'bg-danger' : 'bg-subtle')} aria-hidden="true" />
            <span className="max-w-[10rem] truncate">{run.model}</span>
          </button>
        ))}
      </div>
      <div
        ref={panels}
        onScroll={(event) => setActive(panelAtScroll(event.currentTarget.scrollLeft, event.currentTarget.clientWidth, count))}
        className={cn('scroll-soft flex snap-x snap-mandatory items-start gap-3 overflow-x-auto overscroll-x-contain md:grid md:snap-none md:overflow-visible', COLUMNS[count])}
      >
        {state.runs.map((run, index) => (
          <Column
            key={run.model}
            run={run}
            onOpenSource={openSource}
            action={canChoose(state, index) && (
              <Button variant="primary" size="sm" className="h-11 md:h-8" onClick={() => onChoose(index)}><Check size={14} aria-hidden="true" />Use this answer</Button>
            )}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {busy ? (
          <Button onClick={onStop} className="h-11 md:h-9"><Square size={13} fill="currentColor" aria-hidden="true" />Stop</Button>
        ) : (
          <>
            <p className="mr-auto text-[12.5px] text-subtle">Pick the answer to keep. The others stay with it.</p>
            <Button variant="ghost" onClick={onDiscard} className="h-11 md:h-9"><X size={14} aria-hidden="true" />Discard</Button>
          </>
        )}
      </div>
    </div>
  );
}
