import { Download, History, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { deleteStored, downloadStored, formatSize, type BackupOverview, type StoredBackup } from '../../../../lib/backupApi.js';
import { errorText, formatDate } from '../../../../lib/format.js';
import { Badge, Card, CardBody, ConfirmDialog, DataTable, EmptyState, KeyValue, Section, StatusDot, useToast, type Column } from '../../../../ui/index.js';
import { KIND_TONE } from './view.js';

interface Props {
  backups: StoredBackup[];
  onRestore: (backup: StoredBackup) => void;
  onChanged: () => void;
}

export function StoredBackups({ backups, onRestore, onChanged }: Props) {
  const { toast } = useToast();
  const [toDelete, setToDelete] = useState<StoredBackup | null>(null);

  const columns: Column<StoredBackup>[] = [
    { key: 'name', header: 'Name', sortValue: (b) => b.name, cell: (b) => <span className="font-mono text-[12.5px]">{b.name}</span> },
    { key: 'kind', header: 'Kind', sortValue: (b) => b.kind, cell: (b) => <Badge tone={KIND_TONE[b.kind]}>{b.kind}</Badge> },
    { key: 'createdAt', header: 'Date', sortValue: (b) => b.createdAt, cell: (b) => formatDate(b.createdAt) },
    { key: 'size', header: 'Size', align: 'right', sortValue: (b) => b.size, cell: (b) => formatSize(b.size) },
    { key: 'groups', header: 'Contains', hideOnMobile: true, cell: (b) => b.groups?.join(', ') ?? 'Unknown' },
  ];

  const download = (backup: StoredBackup): void => {
    downloadStored(backup.name).catch((reason: unknown) => toast({ title: 'Download failed', description: errorText(reason), variant: 'error' }));
  };

  return (
    <Section title="Backups on the server" description="Stored in the server backups folder.">
      <DataTable
        caption="Stored backups"
        rows={backups}
        rowKey={(b) => b.name}
        columns={columns}
        defaultSort={{ key: 'createdAt', direction: 'desc' }}
        actions={[
          { label: 'Download', icon: <Download size={15} aria-hidden="true" />, onSelect: download },
          { label: 'Restore', icon: <Undo2 size={15} aria-hidden="true" />, onSelect: onRestore },
          { label: 'Delete', icon: <Trash2 size={15} aria-hidden="true" />, danger: true, onSelect: setToDelete },
        ]}
        empty={<EmptyState icon={History} title="No stored backups yet" text="Use Save on server above to keep one here." />}
      />
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={(open) => { if (!open) setToDelete(null); }}
        title="Delete this backup?"
        description={toDelete ? `${toDelete.name} is removed from the server.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          await deleteStored(toDelete.name);
          toast({ title: 'Backup deleted', variant: 'success' });
          onChanged();
        }}
      />
    </Section>
  );
}

export function AutoBackup({ auto }: { auto: BackupOverview['auto'] }) {
  return (
    <Section title="Automatic backup" description="Set with the BACKUP_AUTO environment variable.">
      <Card>
        <CardBody className="flex flex-col gap-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <StatusDot tone={auto.enabled ? 'success' : 'neutral'} label={auto.enabled ? 'On' : 'Off'} />
            {auto.enabled ? 'On' : 'Off'}
          </div>
          <KeyValue items={[
            { label: 'Last run', value: auto.lastRun ? formatDate(auto.lastRun) : 'Never' },
            { label: 'Next run', value: auto.enabled && auto.nextRun ? formatDate(auto.nextRun) : 'None' },
            { label: 'Kept', value: `The newest ${auto.keep}` },
          ]} />
          <p className="text-xs leading-5 text-subtle">Daily, at the first idle moment after 03:00. Manual and pre-restore backups are never deleted automatically.</p>
        </CardBody>
      </Card>
    </Section>
  );
}
