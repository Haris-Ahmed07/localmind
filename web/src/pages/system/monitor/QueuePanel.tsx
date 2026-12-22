import { ListChecks } from 'lucide-react';
import { formatNumber } from '../../../lib/format.js';
import type { QueueSnapshot } from '../../../lib/harnessApi.js';
import { Badge, Card, CardBody, DataTable, EmptyState, Skeleton, Stat, type Column } from '../../../ui/index.js';
import { queueRows, type QueueRow } from './monitorLogic.js';

const columns: Column<QueueRow>[] = [
  { key: 'state', header: 'State', cell: (r) => <Badge tone={r.state === 'running' ? 'accent' : 'neutral'} dot>{r.state}</Badge> },
  { key: 'model', header: 'Model', cell: (r) => <span className="break-all font-mono text-[13px]">{r.model ?? '-'}</span> },
  { key: 'path', header: 'Path', cell: (r) => <span className="break-all font-mono text-[13px] text-muted">{r.path}</span> },
  { key: 'priority', header: 'Priority', cell: (r) => r.priority },
  { key: 'age', header: 'Age', align: 'right', cell: (r) => `${formatNumber(r.ageMs / 1000)} s` },
];

export function QueuePanel({ queue }: { queue: QueueSnapshot | null }) {
  if (!queue) return <Card><CardBody><Skeleton className="h-24" /></CardBody></Card>;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Running" value={queue.running.length} unit={`/ ${queue.maxConcurrent}`} />
        <Stat label="Waiting" value={queue.waiting.length} unit={`/ ${queue.maxQueue}`} />
        <Stat label="Current model" value={<span className="block truncate text-lg md:text-xl md:leading-9">{queue.currentModel ?? '-'}</span>} className="col-span-2 lg:col-span-1" />
      </div>
      {queue.running.length + queue.waiting.length > 0 && (
        <DataTable caption="Queue" rows={queueRows(queue)} columns={columns} rowKey={(r) => `${r.state}-${r.id}`} empty={<EmptyState icon={ListChecks} title="Queue is empty" />} />
      )}
    </div>
  );
}
