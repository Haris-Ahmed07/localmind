import { Square } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { TurboStatus } from '../../lib/turboApi.js';
import { Badge, Button, Card, StatusDot } from '../../ui/index.js';
import { formatDuration } from './pullStats.js';
import { stateTone } from './turboView.js';

const LOG_LINES = 80;
const NEAR_BOTTOM_PX = 24;

function Terminal({ lines }: { lines: string[] }) {
  const box = useRef<HTMLPreElement>(null);
  const pinned = useRef(true);

  // Follow new lines, unless the reader scrolled up.
  useEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="overflow-hidden rounded-lg bg-[var(--code-bg)] shadow-[inset_0_0_0_1px_var(--border)]">
      <div className="flex items-center gap-2 border-b border-line px-3 py-2 text-xs text-subtle">
        <span aria-hidden="true" className="flex gap-1.5"><i className="size-2 rounded-full bg-surface-3" /><i className="size-2 rounded-full bg-surface-3" /><i className="size-2 rounded-full bg-surface-3" /></span>
        <span className="font-mono">llama-server</span>
        <span className="ml-auto tabular-nums">{lines.length} lines</span>
      </div>
      <pre
        ref={box}
        tabIndex={0}
        aria-label="llama-server log"
        onScroll={(event) => {
          const el = event.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
        }}
        className="scroll-soft m-0 h-56 overflow-auto whitespace-pre-wrap break-all p-3 font-mono text-xs leading-5 text-muted"
      >
        {lines.length > 0 ? lines.join('\n') : 'No output yet. The log appears when a profile starts.'}
      </pre>
    </div>
  );
}

interface Props {
  status: TurboStatus | null;
  busy: boolean;
  onStop: () => void;
}

export function TurboStatusCard({ status, busy, onStop }: Props) {
  const tone = stateTone(status?.state);
  const live = status?.state === 'ready' || status?.state === 'starting';
  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <StatusDot tone={tone} pulse={live} label={status?.state ?? 'unknown'} className="size-3 [&>span]:size-3" />
        <div className="min-w-0 flex-1">
          <p className="break-all text-lg font-semibold tracking-[-0.01em] text-fg">{status?.alias ? `turbo/${status.alias}` : 'No profile running'}</p>
          <p className="mt-0.5 text-[13px] text-muted">
            {status?.pid != null && <span className="tabular-nums">pid {status.pid}</span>}
            {status?.pid != null && status.uptimeS != null && ' · '}
            {status?.uptimeS != null && <span className="tabular-nums">up {formatDuration(status.uptimeS)}</span>}
            {status?.pid == null && status?.uptimeS == null && 'Start a profile below to load it.'}
          </p>
        </div>
        <Badge tone={tone} className="capitalize">{status?.state ?? 'Loading'}</Badge>
        <Button variant="secondary" className="pointer-coarse:h-11" disabled={busy || !status || status.state === 'stopped'} onClick={onStop}>
          <Square size={14} aria-hidden="true" />Stop
        </Button>
      </div>
      {status?.error && <p role="alert" className="break-words rounded-md bg-danger-soft p-3 text-[13px] text-danger">{status.error}</p>}
      <Terminal lines={status?.log.slice(-LOG_LINES) ?? []} />
    </Card>
  );
}
