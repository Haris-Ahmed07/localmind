import { Layers } from 'lucide-react';
import { formatBytes } from '../../../lib/format.js';
import { gpuShare } from '../../../lib/insight.js';
import type { PsModel } from '../../../lib/types.js';
import { Badge, DataTable, EmptyState, type Column } from '../../../ui/index.js';
import { expiry } from './monitorLogic.js';

const columns: Column<PsModel>[] = [
  { key: 'name', header: 'Model', sortValue: (m) => m.name, cell: (m) => <span className="break-all font-mono text-[13px]">{m.name}</span> },
  { key: 'size', header: 'Size', align: 'right', sortValue: (m) => m.size, cell: (m) => formatBytes(m.size) },
  { key: 'vram', header: 'VRAM', align: 'right', sortValue: (m) => m.size_vram, cell: (m) => formatBytes(m.size_vram) },
  {
    key: 'split',
    header: 'Split',
    cell: (m) => {
      const share = gpuShare(m.size, m.size_vram);
      return <Badge tone={share.percent >= 100 ? 'success' : 'warning'}>{share.label === 'partial offload' ? `${share.percent}% GPU` : share.label}</Badge>;
    },
  },
  { key: 'expires', header: 'Unloads', align: 'right', cell: (m) => <span className="text-muted">{expiry(m.expires_at)}</span> },
];

export function LoadedModels({ models }: { models: PsModel[] | null }) {
  return (
    <DataTable
      caption="Loaded models"
      rows={models ?? []}
      columns={columns}
      rowKey={(m) => m.name}
      loading={models === null}
      empty={<EmptyState icon={Layers} title="No model is loaded" text="A model loads when the first request arrives." />}
    />
  );
}
