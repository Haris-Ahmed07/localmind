import { formatBytes } from '../../lib/format.js';
import { Badge, Card, Progress } from '../../ui/index.js';
import { etaSeconds, formatDuration, formatSpeed } from './pullStats.js';

export interface PullProgress {
  status: string;
  completed: number;
  total: number;
}

interface Props {
  model: string;
  progress: PullProgress;
  pulling: boolean;
  bytesPerSec: number | null;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 truncate text-sm font-medium tabular-nums text-fg">{value}</dd>
    </div>
  );
}

export function PullProgressCard({ model, progress, pulling, bytesPerSec }: Props) {
  const known = progress.total > 0;
  const percent = known ? (progress.completed / progress.total) * 100 : undefined;
  const done = progress.status === 'success';
  const eta = pulling && known ? etaSeconds(progress.total, progress.completed, bytesPerSec) : null;
  return (
    <Card className="flex flex-col gap-4 p-4 md:p-5" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="min-w-0 flex-1 break-all font-mono text-sm font-medium text-fg">{model}</p>
        {done ? <Badge tone="success" dot>Ready</Badge> : pulling ? <Badge tone="accent" dot>Downloading</Badge> : <Badge>Stopped</Badge>}
      </div>
      <div className="flex flex-col gap-2">
        <Progress value={done ? 100 : pulling && !known ? undefined : percent ?? 0} aria-label={`Download progress of ${model}`} />
        <p className="truncate text-xs text-muted">{progress.status || 'Starting…'}</p>
      </div>
      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        <Metric label="Progress" value={known ? `${Math.floor(percent ?? 0)}%` : '-'} />
        <Metric label="Layer size" value={known ? `${formatBytes(progress.completed)} / ${formatBytes(progress.total)}` : '-'} />
        <Metric label="Speed" value={pulling ? formatSpeed(bytesPerSec) : '-'} />
        <Metric label="Time left" value={formatDuration(eta)} />
      </dl>
    </Card>
  );
}
