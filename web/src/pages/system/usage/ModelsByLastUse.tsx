import { HardDrive, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { apiFetch, jsonInit } from '../../../lib/api.js';
import { formatBytes, formatDate } from '../../../lib/format.js';
import { formatTokens, lastUsedLabel, type ModelDiskRow } from '../../../lib/usageApi.js';
import { Badge, ConfirmDialog, DataTable, EmptyState, useToast, type Column } from '../../../ui/index.js';
import { sortByStale } from './usageLogic.js';

const columns: Column<ModelDiskRow>[] = [
  { key: 'name', header: 'Model', sortValue: (m) => m.name, cell: (m) => <span className="break-all font-mono text-[13px]">{m.name}</span> },
  { key: 'size', header: 'Size on disk', align: 'right', sortValue: (m) => m.sizeBytes, cell: (m) => formatBytes(m.sizeBytes) },
  {
    key: 'last',
    header: 'Last used',
    sortValue: (m) => m.lastUsed ?? '',
    cell: (m) => (m.lastUsed ? <span title={formatDate(m.lastUsed)}>{lastUsedLabel(m.lastUsed)}</span> : <Badge tone="warning">never</Badge>),
  },
  { key: 'tokens', header: 'Total tokens', align: 'right', sortValue: (m) => m.totalTokens, cell: (m) => formatTokens(m.totalTokens) },
];

export function ModelsByLastUse({ models, onChanged }: { models: ModelDiskRow[]; onChanged: () => void }) {
  const { toast } = useToast();
  const [target, setTarget] = useState<ModelDiskRow | null>(null);
  const remove = async (): Promise<void> => {
    if (!target) return;
    await apiFetch('/api/delete', jsonInit('DELETE', { model: target.name }));
    toast({ title: 'Model deleted', description: target.name, variant: 'success' });
    onChanged();
  };
  return (
    <>
      <DataTable
        caption="Models by last use"
        rows={sortByStale(models)}
        columns={columns}
        rowKey={(m) => m.name}
        actions={[{ label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: setTarget }]}
        empty={<EmptyState icon={HardDrive} title="No models installed" />}
      />
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Delete model from disk?"
        description={<>The files of <code>{target?.name}</code> are removed. This cannot be undone.</>}
        confirmLabel="Delete"
        destructive
        onConfirm={remove}
      />
    </>
  );
}
