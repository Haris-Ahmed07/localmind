import { FlaskConical } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { ThinkingBlock } from '../../chat/ThinkingBlock.js';
import { Markdown } from '../../chat/Markdown.js';
import { nsToMs, tokensPerSecond, type ChatStats } from '../../lib/chat.js';
import { formatNumber } from '../../lib/format.js';
import { EmptyState } from '../../ui/index.js';
import type { Turn } from './playgroundTypes.js';

interface Props {
  turns: Turn[];
  running: boolean;
}

export function PlaygroundOutput({ turns, running }: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [turns]);
  if (turns.length === 0) {
    return <EmptyState icon={FlaskConical} title="Send a message to start" text="Change the settings, send a prompt and compare the speed and the output." className="my-auto" />;
  }
  return (
    <div className="flex flex-col gap-6 px-4 py-5 md:px-6" aria-live="polite" aria-busy={running}>
      {turns.map((turn, index) => {
        const last = index === turns.length - 1;
        if (turn.role === 'user') {
          return (
            <div key={index} className="anim-rise flex justify-end">
              <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-[20px] rounded-br-md bg-surface-2 px-4 py-2.5 text-[15px] shadow-[inset_0_0_0_1px_var(--border)]">{turn.content}</div>
            </div>
          );
        }
        const thinkingNow = running && last && turn.content === '';
        return (
          <div key={index} className="anim-rise min-w-0">
            {turn.thinking && <ThinkingBlock text={turn.thinking} seconds={null} active={thinkingNow} />}
            <Markdown source={turn.content} cursor={running && last && turn.content !== ''} />
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[11px] text-subtle">{label}</dt>
      <dd className="m-0 text-[13px] font-medium tabular-nums text-fg">{value}</dd>
    </div>
  );
}

interface StatsProps {
  stats: ChatStats | null;
  ttft: number | null;
  liveTps: number | null;
  running: boolean;
}

export function PlaygroundStats({ stats, ttft, liveTps, running }: StatsProps) {
  if (running) return <p className="px-4 text-[13px] tabular-nums text-muted md:px-6">{liveTps === null ? 'Waiting for the first token…' : `Live: ${formatNumber(liveTps)} tok/s`}</p>;
  if (!stats) return null;
  const genTps = tokensPerSecond(stats.evalCount, stats.evalDuration);
  return (
    <dl className="m-0 grid grid-cols-3 gap-x-4 gap-y-2 px-4 sm:grid-cols-6 md:px-6">
      <Metric label="Tokens" value={String(stats.evalCount ?? '-')} />
      <Metric label="Speed" value={`${formatNumber(genTps)} tok/s`} />
      <Metric label="Prompt" value={`${stats.promptEvalCount ?? '-'} tok`} />
      <Metric label="TTFT" value={`${formatNumber(ttft, 0)} ms`} />
      <Metric label="Load" value={`${formatNumber(nsToMs(stats.loadDuration), 0)} ms`} />
      <Metric label="Total" value={`${formatNumber(nsToMs(stats.totalDuration), 0)} ms`} />
    </dl>
  );
}
