import type { LucideIcon } from 'lucide-react';
import { formatDate, formatNumber } from '../../lib/format.js';
import type { ModelRecord } from '../../lib/testStore.js';
import { Badge, DataTable, EmptyState, type Column } from '../../ui/index.js';
import { bestValues, isBest, metricOf, type MetricKey } from './leaderboardLogic.js';

interface Props {
  records: ModelRecord[];
  onOpen: (model: string) => void;
  icon: LucideIcon;
}

export function Leaderboard({ records, onOpen, icon }: Props) {
  const best = bestValues(records);
  const metric = (key: MetricKey, digits: number, suffix = ''): Column<ModelRecord> => ({
    key,
    header: { genTps: 'Tok/s', ttftMs: 'TTFT ms', promptTps: 'Prompt tok/s', iq: 'IQ', code: 'Code' }[key],
    align: 'right',
    sortValue: (row) => metricOf(row, key),
    cell: (row) => {
      const value = metricOf(row, key);
      if (value === null) return <span className="text-subtle">-</span>;
      const text = `${formatNumber(value, digits)}${suffix}`;
      return isBest(value, best[key]) ? <Badge tone="success">{text}</Badge> : text;
    },
  });
  const columns: Column<ModelRecord>[] = [
    { key: 'model', header: 'Model', sortValue: (row) => row.model, cell: (row) => <span className="break-all font-mono text-[13px]">{row.model}</span> },
    metric('genTps', 1),
    metric('ttftMs', 0),
    metric('promptTps', 0),
    metric('iq', 0, '%'),
    metric('code', 0, '%'),
    { key: 'date', header: 'Date', sortValue: (row) => new Date(row.date), cell: (row) => <span className="text-muted">{formatDate(row.date)}</span>, hideOnMobile: true },
  ];
  return (
    <DataTable
      caption="Test results"
      rows={records}
      columns={columns}
      rowKey={(row) => row.model}
      onRowClick={(row) => onOpen(row.model)}
      defaultSort={{ key: 'date', direction: 'desc' }}
      empty={<EmptyState icon={icon} title="No results yet" text="Select models and suites, then run the tests." />}
    />
  );
}
