import { Radio } from 'lucide-react';
import { formatNumber } from '../../../lib/format.js';
import type { LogEntry } from '../../../lib/types.js';
import { Badge, DataTable, EmptyState, type Column } from '../../../ui/index.js';
import { statusTone } from './monitorLogic.js';

const mono = 'font-mono text-[13px]';

const columns: Column<LogEntry>[] = [
  {
    key: 'request',
    header: 'Request',
    cell: (e) => <span className={`break-all ${mono}`}><span className="text-muted">{e.method}</span> {e.path}</span>,
  },
  { key: 'status', header: 'Status', cell: (e) => <Badge tone={statusTone(e.status)}>{e.status}</Badge>, sortValue: (e) => e.status },
  { key: 'model', header: 'Model', cell: (e) => <span className={`break-all ${mono}`}>{e.model ?? '-'}</span> },
  { key: 'time', header: 'Time', sortValue: (e) => new Date(e.time), cell: (e) => <span className="text-muted">{new Date(e.time).toLocaleTimeString()}</span> },
  { key: 'ms', header: 'ms', align: 'right', sortValue: (e) => e.durationMs, cell: (e) => e.durationMs },
  { key: 'tokens', header: 'Tokens', align: 'right', sortValue: (e) => e.evalCount, cell: (e) => e.evalCount ?? '-' },
  { key: 'prompt', header: 'Prompt', align: 'right', hideOnMobile: true, sortValue: (e) => e.promptEvalCount, cell: (e) => e.promptEvalCount ?? '-' },
  { key: 'tps', header: 'Tok/s', align: 'right', sortValue: (e) => e.tokensPerSecond, cell: (e) => formatNumber(e.tokensPerSecond) },
  { key: 'ip', header: 'IP', hideOnMobile: true, cell: (e) => <span className={`${mono} text-muted`}>{e.ip}</span> },
];

export function RequestLog({ logs }: { logs: LogEntry[] | null }) {
  return (
    <DataTable
      caption="Recent requests"
      rows={logs ?? []}
      columns={columns}
      rowKey={(e) => String(e.id)}
      loading={logs === null}
      empty={<EmptyState icon={Radio} title="No requests yet" text="Requests show here as they arrive." />}
    />
  );
}
